//! texWorks desktop — native Rust `.exe` / Linux binary. No Node, no npm, no webview dependency.
//!
//! Serves the *same* built PWA frontend (embedded from ../webapp/dist) on a local
//! loopback address, opens it in your default browser, and provides the same
//! `/api/*` contract as the Bun web app:
//!   POST /api/compile   (text/plain LaTeX -> application/pdf | 422 JSON)
//!   POST /api/ai        (Gemini proxy; key from header/body OR env GEMINI_API_KEY)
//!   GET  /api/models    (list Gemini models; key from header OR env)
//!   GET  /api/config    (mode=desktop; requiresKey=true)
//!
//! LaTeX -> PDF uses a real TeX engine found on PATH (tectonic/pdflatex/xelatex/
//! lualatex/latexmk), same preference order and fallback as the web app.
//! App stays tiny; nothing but a TeX engine needs to be installed.

use include_dir::{include_dir, Dir};
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::thread;
use std::time::Duration;

static DIST: Dir<'_> = include_dir!("$CARGO_MANIFEST_DIR/../webapp/dist");

const VERSION: &str = env!("CARGO_PKG_VERSION");
const KEY_ENV_NAME: &str = "GEMINI_API_KEY";
const GEMINI_BASE: &str = "https://generativelanguage.googleapis.com/v1beta";
const DEFAULT_MODEL: &str = "gemini-3.5-flash-lite";

const MODELS: &[(&str, &str)] = &[
    ("gemini-3.5-flash-lite", "Gemini 3.5 Flash-Lite"),
    ("gemini-3.8-flash", "Gemini 3.8 Flash"),
];

// TeX engine preference order (same as web app). latexmk last (needs Perl on MiKTeX).
const ENGINE_ORDER: &[&str] = &["tectonic", "pdflatex", "xelatex", "lualatex", "latexmk"];

static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

fn main() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("failed to bind loopback port");
    let port = listener.local_addr().unwrap().port();
    let url = format!("http://127.0.0.1:{port}");

    println!("texWorks desktop {VERSION}");
    println!("  UI: {url}");
    println!("  LaTeX engine: {}", active_engine_name().unwrap_or_else(|| "NONE FOUND".into()));
    println!("  Gemini key ({KEY_ENV_NAME}): {}", if server_api_key().is_some() { "set" } else { "not set (sidebar will ask)" });
    println!("  Close this window to quit.");

    // Open the default browser (best effort).
    let open_url = url.clone();
    thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(400));
        let _ = open::that(open_url);
    });

    for stream in listener.incoming() {
        match stream {
            Ok(stream) => {
                thread::spawn(move || {
                    let _ = handle_conn(stream);
                });
            }
            Err(e) => eprintln!("connection error: {e}"),
        }
    }
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

struct Request {
    method: String,
    path: String,
    headers: Vec<(String, String)>,
    body: Vec<u8>,
}

impl Request {
    fn header(&self, name: &str) -> Option<&str> {
        let lname = name.to_ascii_lowercase();
        self.headers.iter().find(|(k, _)| k == &lname).map(|(_, v)| v.as_str())
    }
}

fn handle_conn(mut stream: TcpStream) -> std::io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(30))).ok();
    let req = match read_request(&mut stream) {
        Ok(Some(r)) => r,
        Ok(None) => return Ok(()),
        Err(_) => {
            respond(&mut stream, 400, "text/plain; charset=utf-8", b"bad request")?;
            return Ok(());
        }
    };

    route(&mut stream, &req)
}

fn read_request(stream: &mut TcpStream) -> std::io::Result<Option<Request>> {
    let mut buf: Vec<u8> = Vec::new();
    let mut tmp = [0u8; 8192];
    let mut header_end = None;
    // Read until end of headers.
    loop {
        if let Some(pos) = find(&buf, b"\r\n\r\n") {
            header_end = Some(pos);
            break;
        }
        let n = stream.read(&mut tmp)?;
        if n == 0 { break; }
        buf.extend_from_slice(&tmp[..n]);
        if buf.len() > 4 * 1024 * 1024 { break; }
    }
    let header_end = match header_end { Some(p) => p, None => return Ok(None) };
    let header_text = String::from_utf8_lossy(&buf[..header_end]).to_string();
    let mut lines = header_text.split("\r\n");
    let request_line = lines.next().unwrap_or("");
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("").to_string();
    let path = parts.next().unwrap_or("/").to_string();

    let mut headers = Vec::new();
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            headers.push((k.trim().to_ascii_lowercase(), v.trim().to_string()));
        }
    }

    let content_len = headers
        .iter()
        .find(|(k, _)| k == "content-length")
        .and_then(|(_, v)| v.parse::<usize>().ok())
        .unwrap_or(0);

    let mut body = buf[header_end + 4..].to_vec();
    while body.len() < content_len {
        let n = stream.read(&mut tmp)?;
        if n == 0 { break; }
        body.extend_from_slice(&tmp[..n]);
    }
    body.truncate(content_len);

    Ok(Some(Request { method, path, headers, body }))
}

fn find(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|w| w == needle)
}

fn respond(stream: &mut TcpStream, status: u16, content_type: &str, body: &[u8]) -> std::io::Result<()> {
    let reason = match status {
        200 => "OK", 400 => "Bad Request", 403 => "Forbidden", 404 => "Not Found",
        405 => "Method Not Allowed", 422 => "Unprocessable Entity", 500 => "Internal Server Error",
        _ => "OK",
    };
    let headers = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        body.len()
    );
    stream.write_all(headers.as_bytes())?;
    stream.write_all(body)?;
    stream.flush()
}

fn json_respond(stream: &mut TcpStream, status: u16, value: Value) -> std::io::Result<()> {
    respond(stream, status, "application/json; charset=utf-8", value.to_string().as_bytes())
}

// ---------------------------------------------------------------------------
// Routing
// ---------------------------------------------------------------------------

fn route(stream: &mut TcpStream, req: &Request) -> std::io::Result<()> {
    let path = req.path.split('?').next().unwrap_or("/");
    match (req.method.as_str(), path) {
        ("GET", "/api/config") => json_respond(stream, 200, config_json()),
        ("POST", "/api/compile") => handle_compile(stream, req),
        ("POST", "/api/ai") => handle_ai(stream, req),
        ("GET", "/api/models") => handle_models(stream, req),
        _ if path.starts_with("/api/") => json_respond(stream, 404, json!({"error": "not found"})),
        ("GET", _) => serve_static(stream, path),
        _ => respond(stream, 405, "text/plain; charset=utf-8", b"method not allowed"),
    }
}

fn config_json() -> Value {
    let models: Vec<Value> = MODELS.iter().map(|(id, label)| json!({"id": id, "label": label})).collect();
    json!({
        "mode": "desktop",
        "hasServerKey": server_api_key().is_some(),
        "requiresKey": true,
        "keyEnvName": KEY_ENV_NAME,
        "models": models,
        "defaultModel": DEFAULT_MODEL,
        "latexEngine": active_engine_name(),
        "version": VERSION,
    })
}

fn serve_static(stream: &mut TcpStream, path: &str) -> std::io::Result<()> {
    let mut rel = url_decode(path);
    if rel.ends_with('/') { rel.push_str("index.html"); }
    let rel = rel.trim_start_matches('/');
    // strip traversal
    let clean = rel.replace("..", "");

    let candidate = if clean.is_empty() { "index.html".to_string() } else { clean.clone() };

    if let Some(file) = DIST.get_file(&candidate) {
        return respond(stream, 200, mime_for(&candidate), file.contents());
    }
    // directory index
    let dir_index = format!("{candidate}/index.html");
    if let Some(file) = DIST.get_file(dir_index.trim_start_matches('/')) {
        return respond(stream, 200, "text/html; charset=utf-8", file.contents());
    }
    // SPA fallback for extensionless routes
    if !candidate.contains('.') {
        if let Some(index) = DIST.get_file("index.html") {
            return respond(stream, 200, "text/html; charset=utf-8", index.contents());
        }
    }
    respond(stream, 404, "text/plain; charset=utf-8", b"not found")
}

fn mime_for(p: &str) -> &'static str {
    match Path::new(p).extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase().as_str() {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "png" => "image/png",
        "svg" => "image/svg+xml",
        "ico" => "image/x-icon",
        "map" => "application/json; charset=utf-8",
        "woff2" => "font/woff2",
        "txt" => "text/plain; charset=utf-8",
        "pdf" => "application/pdf",
        _ => "application/octet-stream",
    }
}

// ---------------------------------------------------------------------------
// /api/compile
// ---------------------------------------------------------------------------

fn handle_compile(stream: &mut TcpStream, req: &Request) -> std::io::Result<()> {
    let source = String::from_utf8_lossy(&req.body).to_string();
    if source.trim().is_empty() {
        return json_respond(stream, 422, json!({"error": "Empty document."}));
    }
    match compile_latex(&source) {
        Ok((pdf, engine)) => {
            let header_engine = engine.clone();
            // respond() doesn't carry extra headers; build manually to add X-Latex-Engine.
            let body = pdf;
            let headers = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/pdf\r\nContent-Length: {}\r\nX-Latex-Engine: {header_engine}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
                body.len()
            );
            stream.write_all(headers.as_bytes())?;
            stream.write_all(&body)?;
            stream.flush()
        }
        Err(err) => json_respond(stream, 422, json!({"error": err.message, "log": truncate(&err.log, 6000)})),
    }
}

struct CompileError { message: String, log: String }

fn compile_latex(source: &str) -> Result<(Vec<u8>, String), CompileError> {
    let candidates = engines_to_try();
    if candidates.is_empty() {
        return Err(CompileError {
            message: "No LaTeX engine found. Install Tectonic, MiKTeX, or TeX Live \
                      (`tectonic`/`pdflatex`/`xelatex`/`lualatex`/`latexmk` on PATH), or set LATEX_COMPILER.".into(),
            log: String::new(),
        });
    }
    let mut attempts = Vec::new();
    let mut last_log = String::new();
    for (engine, bin) in &candidates {
        match run_engine(engine, bin, source) {
            Ok(pdf) => return Ok((pdf, engine.clone())),
            Err((msg, log)) => {
                attempts.push(format!("[{engine}] {msg}"));
                if !log.is_empty() { last_log = log; }
            }
        }
    }
    Err(CompileError {
        message: format!("All LaTeX engines failed.\n{}", attempts.join("\n")),
        log: last_log,
    })
}

fn run_engine(engine: &str, bin: &Path, source: &str) -> Result<Vec<u8>, (String, String)> {
    let dir = std::env::temp_dir().join(format!(
        "texworks-{}-{}",
        std::process::id(),
        TMP_COUNTER.fetch_add(1, Ordering::SeqCst)
    ));
    let _ = std::fs::create_dir_all(&dir);
    let tex = dir.join("input.tex");
    if let Err(e) = std::fs::write(&tex, source) {
        return Err((format!("cannot write temp file: {e}"), String::new()));
    }
    let out_dir = dir.clone();

    let mut cmd = Command::new(bin);
    cmd.current_dir(&dir).env("max_print_line", "1000");
    add_engine_args(&mut cmd, engine, &tex, &out_dir);

    let output = cmd.output();
    let result = match output {
        Ok(out) => {
            let log = format!("{}\n{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr)).trim().to_string();
            let pdf_path = out_dir.join("input.pdf");
            if out.status.success() && pdf_path.exists() {
                match std::fs::read(&pdf_path) {
                    Ok(pdf) => Ok(pdf),
                    Err(e) => Err((format!("cannot read PDF: {e}"), log)),
                }
            } else {
                Err((extract_error(&log).unwrap_or_else(|| format!("compilation failed ({})", out.status)), log))
            }
        }
        Err(e) => Err((format!("failed to run {engine}: {e}"), String::new())),
    };
    let _ = std::fs::remove_dir_all(&dir);
    result
}

fn add_engine_args(cmd: &mut Command, engine: &str, tex: &Path, out_dir: &Path) {
    let tex_s = tex.to_string_lossy().to_string();
    let out_s = out_dir.to_string_lossy().to_string();
    match engine {
        "tectonic" => { cmd.arg("--outdir").arg(&out_s).arg("--keep-logs").arg("--").arg(&tex_s); }
        "latexmk" => {
            cmd.arg("-pdf").arg("-interaction=nonstopmode").arg("-halt-on-error").arg("-no-shell-escape")
                .arg(format!("-outdir={out_s}")).arg(&tex_s);
        }
        _ => {
            cmd.arg("-interaction=nonstopmode").arg("-halt-on-error").arg("-no-shell-escape")
                .arg(format!("-output-directory={out_s}")).arg(&tex_s);
        }
    }
}

fn extract_error(log: &str) -> Option<String> {
    let errs: Vec<&str> = log.lines().filter(|l| l.starts_with('!') || l.to_lowercase().contains("error")).take(8).collect();
    if !errs.is_empty() { return Some(errs.join("\n")); }
    let tail: Vec<&str> = log.lines().rev().take(8).collect::<Vec<_>>().into_iter().rev().collect();
    if tail.is_empty() { None } else { Some(tail.join("\n")) }
}

// ---------------------------------------------------------------------------
// TeX engine discovery (PATH search; cross-platform)
// ---------------------------------------------------------------------------

fn engines_to_try() -> Vec<(String, PathBuf)> {
    if let Ok(ov) = std::env::var("LATEX_COMPILER") {
        let ov = ov.trim().to_string();
        if !ov.is_empty() {
            let bin = which(&ov).unwrap_or_else(|| PathBuf::from(&ov));
            let engine = engine_from_name(&ov);
            return vec![(engine, bin)];
        }
    }
    let mut out = Vec::new();
    for engine in ENGINE_ORDER {
        if let Some(bin) = which(engine) {
            out.push((engine.to_string(), bin));
        }
    }
    out
}

fn active_engine_name() -> Option<String> {
    engines_to_try().into_iter().next().map(|(e, b)| format!("{e} ({})", b.display()))
}

fn engine_from_name(name: &str) -> String {
    let n = name.to_lowercase();
    if n.contains("tectonic") { "tectonic".into() }
    else if n.contains("latexmk") { "latexmk".into() }
    else if n.contains("xelatex") { "xelatex".into() }
    else if n.contains("lualatex") { "lualatex".into() }
    else { "pdflatex".into() }
}

fn which(name: &str) -> Option<PathBuf> {
    let name_path = Path::new(name);
    if name_path.is_absolute() || name.contains('/') || name.contains('\\') {
        if name_path.exists() { return Some(name_path.to_path_buf()); }
    }
    let path_var = std::env::var_os("PATH")?;
    let exts: Vec<String> = if cfg!(windows) {
        std::env::var("PATHEXT").unwrap_or_else(|_| ".COM;.EXE;.BAT;.CMD".into())
            .split(';').map(|s| s.to_string()).collect()
    } else { vec![String::new()] };

    for dir in std::env::split_paths(&path_var) {
        let direct = dir.join(name);
        if direct.is_file() { return Some(direct); }
        if cfg!(windows) {
            for ext in &exts {
                let cand = dir.join(format!("{name}{ext}"));
                if cand.is_file() { return Some(cand); }
                let cand_lower = dir.join(format!("{name}{}", ext.to_lowercase()));
                if cand_lower.is_file() { return Some(cand_lower); }
            }
        }
    }
    None
}

// ---------------------------------------------------------------------------
// Gemini
// ---------------------------------------------------------------------------

fn server_api_key() -> Option<String> {
    for var in ["GEMINI_API_KEY", "GOOGLE_API_KEY", "GOOGLE_GENERATIVE_AI_API_KEY"] {
        if let Ok(v) = std::env::var(var) {
            let v = v.trim().to_string();
            if !v.is_empty() { return Some(v); }
        }
    }
    None
}

fn gemini_key(req: &Request, body_key: Option<&str>) -> Option<String> {
    if let Some(h) = req.header("x-gemini-api-key") {
        let h = h.trim();
        if !h.is_empty() { return Some(h.to_string()); }
    }
    if let Some(b) = body_key {
        let b = b.trim();
        if !b.is_empty() { return Some(b.to_string()); }
    }
    server_api_key()
}

fn handle_ai(stream: &mut TcpStream, req: &Request) -> std::io::Result<()> {
    let body: Value = serde_json::from_slice(&req.body).unwrap_or(json!({}));
    let body_key = body.get("key").and_then(|v| v.as_str());
    let key = match gemini_key(req, body_key) {
        Some(k) => k,
        None => return json_respond(stream, 401, json!({"error": format!("No Gemini API key. Provide one in the sidebar or set {KEY_ENV_NAME}.")})),
    };
    let model = body.get("model").and_then(|v| v.as_str()).unwrap_or(DEFAULT_MODEL).trim_start_matches("models/").to_string();
    let system = body.get("system").and_then(|v| v.as_str()).map(|s| s.to_string());

    let mut contents = Vec::new();
    if let Some(msgs) = body.get("messages").and_then(|v| v.as_array()) {
        for m in msgs {
            let text = m.get("text").and_then(|v| v.as_str()).unwrap_or("");
            if text.is_empty() { continue; }
            let role = if m.get("role").and_then(|v| v.as_str()) == Some("model") { "model" } else { "user" };
            contents.push(json!({"role": role, "parts": [{"text": text}]}));
        }
    }
    if contents.is_empty() {
        return json_respond(stream, 400, json!({"error": "No messages provided."}));
    }

    let mut payload = json!({
        "contents": contents,
        "generationConfig": { "temperature": 0.4, "maxOutputTokens": 8192 }
    });
    if let Some(sys) = system {
        payload["systemInstruction"] = json!({"parts": [{"text": sys}]});
    }

    let client = match reqwest::blocking::Client::builder().timeout(Duration::from_secs(120)).build() {
        Ok(c) => c,
        Err(e) => return json_respond(stream, 500, json!({"error": format!("http client: {e}")})),
    };
    let url = format!("{GEMINI_BASE}/models/{}:generateContent", url_encode(&model));
    let resp = client.post(&url).header("x-goog-api-key", &key).json(&payload).send();

    match resp {
        Ok(r) => {
            let status = r.status().as_u16();
            let raw: Value = r.json().unwrap_or(json!({}));
            if (200..300).contains(&status) {
                json_respond(stream, 200, json!({"text": extract_text(&raw)}))
            } else {
                json_respond(stream, status, json!({"error": api_error(&raw).unwrap_or_else(|| format!("Gemini API error {status}"))}))
            }
        }
        Err(e) => json_respond(stream, 502, json!({"error": format!("Gemini request failed: {e}")})),
    }
}

fn handle_models(stream: &mut TcpStream, req: &Request) -> std::io::Result<()> {
    let key = match gemini_key(req, None) {
        Some(k) => k,
        None => return json_respond(stream, 401, json!({"error": "No Gemini API key."})),
    };
    let client = match reqwest::blocking::Client::builder().timeout(Duration::from_secs(60)).build() {
        Ok(c) => c, Err(e) => return json_respond(stream, 500, json!({"error": e.to_string()})),
    };
    let mut out: Vec<Value> = Vec::new();
    let mut page_token: Option<String> = None;
    loop {
        let mut url = format!("{GEMINI_BASE}/models?pageSize=1000");
        if let Some(t) = &page_token { url.push_str("&pageToken="); url.push_str(&url_encode(t)); }
        match client.get(&url).header("x-goog-api-key", &key).send() {
            Ok(r) => {
                let status = r.status().as_u16();
                let raw: Value = r.json().unwrap_or(json!({}));
                if !(200..300).contains(&status) {
                    return json_respond(stream, status, json!({"error": api_error(&raw).unwrap_or_else(|| format!("Gemini API error {status}"))}));
                }
                if let Some(models) = raw.get("models").and_then(|v| v.as_array()) {
                    for m in models {
                        let id = m.get("name").and_then(|v| v.as_str()).unwrap_or("").trim_start_matches("models/");
                        if id.is_empty() { continue; }
                        if let Some(methods) = m.get("supportedGenerationMethods").and_then(|v| v.as_array()) {
                            let can = methods.iter().any(|x| x.as_str() == Some("generateContent"));
                            if !can { continue; }
                        }
                        let label = m.get("displayName").and_then(|v| v.as_str());
                        out.push(json!({"id": id, "label": label.map(|l| format!("{l} ({id})")).unwrap_or_else(|| id.to_string())}));
                    }
                }
                page_token = raw.get("nextPageToken").and_then(|v| v.as_str()).map(|s| s.to_string());
                if page_token.is_none() { break; }
            }
            Err(e) => return json_respond(stream, 502, json!({"error": format!("Gemini request failed: {e}")})),
        }
    }
    json_respond(stream, 200, json!({"models": out}))
}

fn extract_text(raw: &Value) -> String {
    raw.get("candidates").and_then(|c| c.get(0)).and_then(|c| c.get("content"))
        .and_then(|c| c.get("parts")).and_then(|p| p.as_array())
        .map(|parts| parts.iter().filter_map(|p| p.get("text").and_then(|t| t.as_str())).collect::<Vec<_>>().join(""))
        .unwrap_or_default().trim().to_string()
}

fn api_error(raw: &Value) -> Option<String> {
    let err = raw.get("error")?;
    let msg = err.get("message").and_then(|v| v.as_str())?;
    match err.get("status").and_then(|v| v.as_str()) {
        Some(s) => Some(format!("{s}: {msg}")),
        None => Some(msg.to_string()),
    }
}

// ---------------------------------------------------------------------------
// small utils
// ---------------------------------------------------------------------------

fn truncate(s: &str, n: usize) -> String {
    if s.len() <= n { return s.to_string(); }
    let mut start = s.len() - n;
    while start < s.len() && !s.is_char_boundary(start) { start += 1; }
    s[start..].to_string()
}

fn url_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hi = hex_val(bytes[i + 1]); let lo = hex_val(bytes[i + 2]);
            if let (Some(h), Some(l)) = (hi, lo) { out.push(h * 16 + l); i += 3; continue; }
        }
        if bytes[i] == b'+' { out.push(b' '); i += 1; continue; }
        out.push(bytes[i]); i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn hex_val(b: u8) -> Option<u8> {
    match b { b'0'..=b'9' => Some(b - b'0'), b'a'..=b'f' => Some(b - b'a' + 10), b'A'..=b'F' => Some(b - b'A' + 10), _ => None }
}

fn url_encode(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}
