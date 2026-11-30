# Architecture

texWorks is **two thin shells around one shared frontend and one shared API contract**. No Node/npm; Bun + Rust. The only runtime dependency besides the app is a **TeX engine** (for PDF) and network (for Gemini).

## Big picture

```
                         ┌──────────────────────────────────────┐
   ONE frontend bundle   │  webapp/dist  (CodeMirror + PDF.js)   │  built once by Bun
                         └───────────────┬──────────────┬────────┘
                                         │              │
                     served by ──────────┘              └────────── embedded into
                                                                   ┌──────────────┐
   ┌─────────────────────────────┐                                 │   desktop    │
   │   webapp   (Bun.serve)      │                                 │  (Rust .exe) │
   │   serves dist + /api/*      │                                 │ loopback +   │
   │   Gemini key from env       │                                 │ /api/* + UI  │
   └──────────────┬──────────────┘                                 │ key local    │
                  │                                                └──────┬───────┘
                  │              IDENTICAL /api/* contract                │
                  └──────────────────────┬───────────────────────────────┘
                                         ▼
        ┌────────────────────────────────┴────────────────────────────────┐
        │  POST /api/compile → LaTeX→PDF (external TeX engine chain)        │
        │  POST /api/ai      → Gemini generateContent  (server-side key)    │
        │  GET  /api/models  → Gemini models.list                           │
        │  GET  /api/config  → mode / key-source / models / engine          │
        └───────────────────────────────────────────────────────────────────┘
                                         │                         │
                                         ▼                         ▼
                          tectonic/pdflatex/xelatex/        Gemini API
                          lualatex/latexmk → PDF            generativelanguage.googleapis.com
```

## Frontend (`webapp/src`, `webapp/public`)

- **`main.ts`** — everything UI. Builds a CodeMirror 6 `EditorView` (`basicSetup`, `stex`, oneDark, closeBrackets, autocompletion + custom source, Tab→`acceptCompletion`→`insertTab`, `Mod+S`, line wrap, persistence). Real-time loop: `docChanged` → debounce 300 ms → `POST /api/compile` → bytes → `renderPdf`, `compileSeq` drops stale. PDF.js renders each page to `<canvas>`; zoom/fit/scroll-preserve; download blob; `#latexLog`; status pill. **Gemini sidebar** (`buildSidebar`): key paste + key-file + remember, model select + custom + `GET /api/models`, prompt + context scope, `POST /api/ai`, insert modes. `GET /api/config` picks `mode`. Registers `/sw.js`.
- **`latex-completions.ts`** — `latexCompletionSource`: ~180 commands, environments, Greek, packages; `snippetCompletion`; `\begin/\end` + open-env matching; `\usepackage`.
- **`public/`** — `index.html`, `styles.css`, `manifest.json` (PWA), `sw.js`, generated icons.
- **Build (`scripts/build.ts`, Bun.build)** — bundle `main.ts`→`dist/app.js`, copy public, copy `pdf.worker.min.mjs`. `scripts/gen-icons.ts` — dependency-free PNG/ICO writer.

## Web app (`webapp`, Bun)

`server.ts` — `Bun.serve`: safe static from `dist` + SPA fallback; `/api/*`. `compiler.ts`; `gemini.ts`. **`mode=web`, `hasServerKey=!!GEMINI_API_KEY`, `requiresKey=false`.** Gemini key **server-side**, never to client.

## Desktop (`desktop`, Rust)

Single binary `texworks`. `main.rs`:

- `include_dir!("../webapp/dist")` embeds the **same** frontend; `build.rs` creates a placeholder if absent.
- `std::net::TcpListener` loopback (`127.0.0.1:0`), thread-per-connection, hand-rolled minimal HTTP (request line, headers, `Content-Length`, body); routing; safe static; SPA fallback. **No async runtime, no webview.**
- `open::that` opens default browser; prints URL; Ctrl+C/close quits.
- Same `/api/*`; **`mode=desktop`, `requiresKey=true`**; `x-gemini-api-key`/body key + env fallback.
- `reqwest::blocking` + **rustls** (no OpenSSL) → Gemini; `serde_json`.
- Cross-platform `which` (`PATHEXT` on Windows); temp dirs; `LATEX_COMPILER`.
- Release profile `strip/lto/panic=abort/opt-level=3/codegen-units=1`.

### Why not Tauri/WebView?

Smallest + zero system deps + verifiable + identical UI; opens the system browser. Core would port to Tauri unchanged.

## LaTeX→PDF (`compiler.ts` + Rust `run_engine`)

Write temp `input.tex`; spawn engine; read `input.pdf`; cleanup. **Order** `tectonic → pdflatex → xelatex → lualatex → latexmk`, **fallback on failure**, `LATEX_COMPILER` override. Flags: `-interaction=nonstopmode -halt-on-error -no-shell-escape`, output dir; `-pdf` for latexmk; `--outdir` for tectonic. Nonzero exit / no PDF → next engine → aggregated error. App **doesn't bundle TeX**.

## Gemini (`gemini.ts` + Rust)

REST `v1beta`. `POST /models/{model}:generateContent` (`x-goog-api-key`; `systemInstruction`; `generationConfig`; role user/model) → `candidates[0].content.parts[].text`. `GET /models?pageSize=1000` (+`pageToken`; filter `generateContent`). Key precedence: header/body > `GEMINI_API_KEY` > `GOOGLE_API_KEY` > `GOOGLE_GENERATIVE_AI_API_KEY`. **Webapp key server-side.** Models `gemini-3.5-flash-lite`, `gemini-3.8-flash`, custom + live.

## Knowledge graph

`graphify-out/` (graphify): `graph.json`, `graph.html`, `GRAPH_REPORT.md`. ~263 nodes / ~405 edges / ~16 communities; hubs `main.rs`, `server.ts`, `main.ts`, `route()`, `buildSidebar()`, `compileNow()`. Rebuild `graphify update .`.

## Workflow

`skills.md`: graphify → archify → issue → PR → squash-merge → delete branch → close issue (PR # + text) → GitHub Release (`.exe` + notes in release, not repo).
