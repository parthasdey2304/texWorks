<div align="center">

# texWorks

**Real-time LaTeX editor** with **live PDF preview**, **syntax highlighting**, **VS Code–style autocomplete**, and a **Gemini AI** sidebar.

Two small apps, one shared UI: an **installable web PWA on Bun** + a **native Rust desktop `.exe`/Linux binary**.
**No Node.js. No npm.** Frontend uses **Bun**; desktop is **Rust**.

[Web app](#web-app-pwa--webapp) · [Desktop](#desktop-app-native-exe--linux--desktop) · [Features](#features) · [AI](#gemini-ai) · [LaTeX engine](#latex-engine) · [API](#api-contract) · [Architecture](ARCHITECTURE.md) · [Workflow](skills.md)

</div>

---

## Two directories

```
texWorks/
├── webapp/      🌐 installable PWA on Bun        (manifest.json · sw.js · PWA icons)
└── desktop/     🖥️ native Rust binary            (Windows texworks.exe · Linux)
```

Both render **one** frontend bundle (`webapp/dist`) and speak **one** `/api/*` contract. The webapp serves it with **Bun**; the desktop app **embeds** it in the single native binary.

## Features

- **Left:** LaTeX editor — CodeMirror 6, **`stex` highlighting**, bracket matching, close-brackets, line wrap, history, search/fold.
- **Right:** **live PDF**, re-rendered in real time (**300 ms** debounce, `Mod+S`, stale-result protection), **PDF.js**, zoom in/out/fit, scroll-preserve, **download**, error log, last-good PDF kept.
- **Autocomplete (VS Code):** `\` → ~180 LaTeX commands/environments/Greek/packages + snippets; **Tab accepts**; `\begin{…}` auto-closes `\end{…}`; `\end{` suggests matching env; `\usepackage{` suggestions.
- **PWA:** `manifest.json` + offline service worker + generated icons (any + maskable + SVG); **Install** on any device. *(webapp)*
- **Gemini AI** sidebar (top-right ✦).
- **Tiny:** no bundled TeX; thin server; 7.4 MB desktop binary.

## Prerequisites

| Need | Notes |
|---|---|
| **Bun** ≥ 1.1 | no Node, no npm → https://bun.sh |
| **A TeX engine** on `PATH` | **Tectonic** (recommended, self-contained) or **MiKTeX** / **TeX Live** (`pdflatex`, `xelatex`, `lualatex`, `latexmk`). `latexmk` needs Perl. Override `LATEX_COMPILER`. |
| **Rust** *(desktop)* | `cargo`. Windows: **MSVC Build Tools + Windows SDK**. Linux: any `cc`. |
| **Gemini key** *(AI)* | https://aistudio.google.com/apikey (free tier ok) |

## Web app (PWA) — `webapp/`

```sh
cd webapp
bun install                 # no npm
bun run build               # Bun.build → webapp/dist (+PWA assets, PDF.js worker)
bun run start               # Bun.serve :3000   (PORT / HOST env)
# or: bun run gen-icons && bun run dev
```

Open `http://localhost:3000` → **Install** as an app. **No Node anywhere.**

### Gemini key (web) — e.g. Vercel

Set a **server-side** environment variable; it's **never sent to the browser** and **not** requested in the sidebar:

```sh
GEMINI_API_KEY=your_key_here        # Vercel → Project → Settings → Environment Variables
```

`GOOGLE_API_KEY` / `GOOGLE_GENERATIVE_AI_API_KEY` also accepted. Model id chosen in the sidebar. See `webapp/.env.example`.

**Deploy on Vercel:** Preset *Other*; build `bun run build`; output `webapp/dist`; set `GEMINI_API_KEY`. PDF compilation needs a runnable TeX engine in the runtime (**tectonic**); `/api/*` are plain `Request→Response`. `PORT`, `HOST`, `LATEX_COMPILER` supported.

## Desktop app (native `.exe` / Linux) — `desktop/`

```sh
# 1) shared frontend
cd webapp && bun install && bun run build

# 2) native binary
cd ../desktop && cargo build --release
# → desktop/target/release/texworks.exe   (Windows)
# → desktop/target/release/texworks       (Linux)
```

…or `desktop/build.ps1` / `desktop/build.sh`. Run `texworks(.exe)`: it starts a **local loopback server**, **opens your default browser**, serves the embedded UI + `/api/*`. Close to quit. **No Node, no npm, no WebView, no extra frontend server.** Same UI + same API; `mode=desktop`, `requiresKey=true`.

**Gemini (desktop):** sidebar asks for key — **paste** or **“Key file…”**; stored **locally**; sent only to Google; `GEMINI_API_KEY` env fallback.

**Windows linking:** `rustup default stable-x86_64-pc-windows-msvc`, **VS Build Tools 2022** (`Microsoft.VisualStudio.Workload.VCTools`) + **Windows SDK**; or `x86_64-pc-windows-gnu`. No Node. Release profile `strip`, `lto`, `panic=abort`, `opt-level=3`, `codegen-units=1`.

## Gemini AI

- **Models:** default **`gemini-3.5-flash-lite` (Gemini 3.5 Flash-Lite)** + **`gemini-3.8-flash` (Gemini 3.8 Flash)**; any exact id; `↻` lists your account live. *(official ids; no `gemini-3.5-flashlight`.)*
- **Ask →** insert at cursor · replace selection · replace document · copy; LaTeX system prompt; context scope (document/selection/none).
- **Key:** web → server env; desktop → local paste/key-file + env; sent only to `generativelanguage.googleapis.com`. No key in code/repo.

## LaTeX engine

Tiny app; **TeX isn’t bundled**. First on `PATH`, **fallback on failure**, `LATEX_COMPILER` override:

```
tectonic → pdflatex → xelatex → lualatex → latexmk
```

**Tectonic** is the easiest self-contained choice. Real-time re-compile each ~300 ms.

## API contract (identical on both)

| Route | In | Out |
|---|---|---|
| `POST /api/compile` | `text/plain` LaTeX | `application/pdf` · `422 {error, log}` |
| `POST /api/ai` | `{model, key?, system?, messages:[{role,text}]}` + `x-gemini-api-key` | `{text}` |
| `GET /api/models` | `x-gemini-api-key` | `{models:[{id,label}]}` |
| `GET /api/config` | – | `{mode, hasServerKey, requiresKey, keyEnvName, models, defaultModel, latexEngine, version}` |

## Project layout

```
webapp/  package.json · server.ts · compiler.ts · gemini.ts ·
         src/{main.ts, latex-completions.ts} · public/{manifest.json, sw.js, styles.css, index.html, icons} ·
         scripts/{build.ts, gen-icons.ts} · .env.example
desktop/ Cargo.toml · build.rs · build.ps1/sh · src/main.rs   (single native binary)
```

## Workflow

Every job ends with **graphify → archify → issue → PR → squash-merge → delete branch → close issue → GitHub Release (`.exe` + release notes in the release, not the repo)**. See **[skills.md](skills.md)**. Architecture: **[ARCHITECTURE.md](ARCHITECTURE.md)**. Knowledge graph: `graphify-out/`. Work categories: **[PLAN.md](PLAN.md)**.

## License

MIT.
