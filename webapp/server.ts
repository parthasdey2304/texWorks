/**
 * texWorks web app — Bun server.
 * Serves the built PWA from ./dist and exposes:
 *   POST /api/compile   (text/plain LaTeX -> application/pdf | 422 JSON error)
 *   POST /api/ai        (Gemini proxy; key from body/header OR env GEMINI_API_KEY)
 *   GET  /api/models    (list Gemini models; key from header OR env)
 *   GET  /api/config
 * Run with Bun: `bun run start` (build first). No node/npm required.
 */
import { fileURLToPath } from "node:url";
import path from "node:path";
import { existsSync, statSync } from "node:fs";
import { compileLatex, activeEngineName } from "./compiler.ts";
import { generateContent, listModels, serverApiKey, KEY_ENV_NAME, DEFAULT_MODELS, DEFAULT_MODEL, GeminiError } from "./gemini.ts";

const DIST = fileURLToPath(new URL("./dist", import.meta.url));
const PORT = Number(process.env.PORT ?? 3000);
const HOST = process.env.HOST ?? "0.0.0.0";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
  ".map": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".pdf": "application/pdf",
};

const server = Bun.serve({
  port: PORT,
  hostname: HOST,
  async fetch(req) {
    const url = new URL(req.url);
    const p = url.pathname;

    try {
      if (p === "/api/config") return json(config());
      if (p === "/api/compile" && req.method === "POST") return await handleCompile(req);
      if (p === "/api/ai" && req.method === "POST") return await handleAi(req);
      if (p === "/api/models" && req.method === "GET") return await handleModels(req, url);
      if (p.startsWith("/api/")) return json({ error: "not found" }, 404);
    } catch (e) {
      return json({ error: String(e) }, 500);
    }

    return serveStatic(p);
  },
});

function config() {
  return {
    mode: "web" as const,
    hasServerKey: serverApiKey() != null,
    requiresKey: false, // web app uses server env var
    keyEnvName: KEY_ENV_NAME,
    models: DEFAULT_MODELS,
    defaultModel: DEFAULT_MODEL,
    latexEngine: activeEngineName(),
    version: "0.1.0",
  };
}

async function handleCompile(req: Request): Promise<Response> {
  const source = await req.text();
  if (!source.trim()) return json({ error: "Empty document." }, 422);
  const result = await compileLatex(source);
  if (result.pdf) {
    return new Response(result.pdf as BodyInit, {
      status: 200,
      headers: {
        "content-type": "application/pdf",
        "cache-control": "no-store",
        "x-latex-engine": result.engine ?? "",
      },
    });
  }
  return json({ error: result.error ?? "Compilation failed", log: truncate(result.log) }, 422);
}

async function handleAi(req: Request): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as {
    model?: string; key?: string; system?: string; messages?: Array<{ role: string; text: string }>;
  };
  const headerKey = req.headers.get("x-gemini-api-key");
  try {
    const messages = (body.messages ?? [])
      .filter((m) => typeof m?.text === "string" && m.text.length > 0)
      .map((m) => ({ role: m.role === "model" ? "model" : "user", text: m.text }));
    if (messages.length === 0) return json({ error: "No messages provided." }, 400);
    const { text } = await generateContent({
      model: body.model,
      key: headerKey || body.key || null,
      system: body.system,
      messages,
    });
    return json({ text });
  } catch (e) {
    const status = e instanceof GeminiError ? e.status : 500;
    return json({ error: e instanceof Error ? e.message : String(e) }, status);
  }
}

async function handleModels(req: Request, url: URL): Promise<Response> {
  const key = req.headers.get("x-gemini-api-key") || url.searchParams.get("key") || null;
  try {
    const models = await listModels(key);
    return json({ models });
  } catch (e) {
    const status = e instanceof GeminiError ? e.status : 500;
    return json({ error: e instanceof Error ? e.message : String(e) }, status);
  }
}

function serveStatic(pathname: string): Response {
  let rel = decodeURIComponent(pathname);
  if (rel.endsWith("/")) rel += "index.html";
  // prevent path traversal
  const safe = rel.replace(/\.\.+/g, "").replace(/^\/+/, "");
  const candidate = path.join(DIST, safe);
  if (!candidate.startsWith(DIST)) return new Response("forbidden", { status: 403 });

  // exact file
  if (existsSync(candidate) && !isDirectory(candidate)) return file(candidate);
  // directory index
  const dirIndex = path.join(candidate, "index.html");
  if (existsSync(dirIndex)) return file(dirIndex);
  // SPA fallback for extensionless routes
  if (!path.extname(safe)) {
    const index = path.join(DIST, "index.html");
    if (existsSync(index)) return file(index);
  }
  return new Response("not found", { status: 404 });
}

function isDirectory(p: string): boolean {
  try { return statSync(p).isDirectory(); } catch { return false; }
}

function file(filePath: string): Response {
  const ext = path.extname(filePath).toLowerCase();
  const type = MIME[ext] ?? "application/octet-stream";
  const headers: Record<string, string> = { "content-type": type };
  if (path.basename(filePath) === "sw.js") headers["cache-control"] = "no-cache";
  return new Response(Bun.file(filePath), { headers });
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8" } });
}

function truncate(s: string, n = 6000): string { return s.length > n ? s.slice(-n) : s; }

console.log(`texWorks web app → http://localhost:${server.port}`);
console.log(`  serving ${DIST}`);
console.log(`  LaTeX engine: ${activeEngineName() ?? "NONE FOUND"}`);
console.log(`  Gemini key (${KEY_ENV_NAME}): ${serverApiKey() ? "set" : "not set"}`);
