# Work plan & categorization

Two deliverables, one shared frontend, one shared API contract.

## Shared core

- **Frontend** (`webapp/src`, built with Bun → `webapp/dist`): CodeMirror 6 LaTeX editor, PDF.js preview, sidebar, PWA shell. Identical bundle served by Bun (webapp) and embedded in Rust (desktop).
- **API contract** (`POST /api/compile`, `POST /api/ai`, `GET /api/models`, `GET /api/config`). Implemented twice, same shape.
- **LaTeX→PDF** (`webapp/compiler.ts` + `desktop/src/main.rs`): shell out to a real TeX engine, `tectonic → pdflatex → xelatex → lualatex → latexmk`, fallback on failure, `LATEX_COMPILER` override. App itself stays tiny; TeX isn’t bundled.
- **Gemini** (`webapp/gemini.ts` + Rust in `desktop`): REST `generateContent`, `models.list`, key handling. Defaults `gemini-3.5-flash-lite`, `gemini-3.8-flash`.

## Category 1 — Web app (PWA, Bun) — `webapp/`

- [x] `bun` project, no node/npm
- [x] `public/manifest.json` (installable anywhere), `sw.js`, generated icons (`scripts/gen-icons.ts`, dependency-free PNG writer), `maskable`
- [x] `index.html`, `styles.css`, two-pane layout (editor left, PDF right), splitter, mobile
- [x] `src/main.ts` editor + real-time compile + render + sidebar
- [x] `src/latex-completions.ts` ~180 commands/envs/Greek/packages + snippets + `\end` matching; **Tab** accepts
- [x] `server.ts` Bun.serve static + `/api/*`
- [x] `compiler.ts`, `gemini.ts`
- [x] `.env.example`, Vercel notes, `GEMINI_API_KEY` server env
- [x] `bun run build|start|dev|gen-icons`

## Category 2 — Desktop app (native Rust `.exe` / Linux) — `desktop/`

- [x] single Rust binary, `cargo build --release`, **no Node/npm, no WebView, no extra runtime**
- [x] `include_dir!` embedded frontend (`webapp/dist`), `build.rs` placeholder
- [x] hand-rolled loopback HTTP server (std), threads, no async runtime for serving
- [x] same `/api/*`, mode=desktop, `requiresKey=true`
- [x] Gemini via `reqwest` blocking + `rustls` (no OpenSSL), key paste/key-file + env fallback
- [x] cross-platform `which`, `PATHEXT`, temp dirs; Linux + Windows
- [x] opens default browser (`open`), prints URL, `Ctrl+C`/close quits
- [x] tiny release profile (`strip`, `lto`, `panic=abort`, `opt-level=3`)
- [x] output `texworks.exe` (Windows) / `texworks` (Linux)

## Category 3 — Real-time PDF

- [x] debounce 300 ms, `Mod+S`, compile token to drop stale results
- [x] PDF.js render, per-page canvas, zoom in/out/fit, scroll preserve, download PDF
- [x] last-good PDF kept; error log (`!` lines) shown; status pill
- [x] 422 error contract + log; never crashes the editor

## Category 4 — Autocomplete & highlighting

- [x] `stex` syntax highlighting, `oneDark`, bracket matching, close brackets, line wrapping, history, search, fold
- [x] completion source + snippets, `validFor`, `Tab` accept, explicit `Ctrl+Space`
- [x] `\begin/\end` env matching, `\usepackage` suggestions, open-env suggestion for `\end{`

## Category 5 — Gemini AI

- [x] sidebar (top-right ✦), key input + key-file + remember locally, model select + custom id + live `↻`
- [x] ask → insert at cursor / replace selection / replace document / copy; LaTeX system prompt; context scope
- [x] server proxy (key never hits browser on web); desktop key stays local

## Category 6 — Verification (this machine)

- [x] webapp `bun install` + `bun run build` ✓
- [x] Bun server `/api/config`, `/api/compile` ✓ (`%PDF-`, 422 path) with **tectonic 0.17**
- [x] `cargo check` ✓ ; `cargo build --release` → `texworks.exe` (7.4 MB) ✓
- [x] desktop `/api/config`, static, `/api/compile` → `%PDF-` ✓
- [~] Gemini live call: code path complete; not run here (no API key in sandbox)
- [~] this sandbox’s **MiKTeX is broken on its Windows** (no Perl, unsupported OS) → verified with **tectonic**; production machines with working MiKTeX/TeX Live also supported

## Toolchains used (no Node/npm)

- **Bun** 1.4.4
- **Rust** 1.100 (MSVC; built with VS Build Tools 2022 + Windows SDK 10.0.22621; Linux needs `cc`)
- **tectonic** (downloaded standalone for testing; not required by the app if MiKTeX/TeX Live present)
