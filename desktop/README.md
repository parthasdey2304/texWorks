# texWorks desktop (native Rust)

Native **Windows `.exe`** / **Linux** binary. No Node, no npm, no WebView, no extra frontend server.
Serves the shared `webapp/dist` from inside the binary on `127.0.0.1` and opens your default browser.

## Build

```sh
# 1) shared frontend
cd ../webapp && bun install && bun run build

# 2) native binary
cd ../desktop && cargo build --release
```

- **Windows artifact:** `desktop/target/release/texworks.exe`
- **Linux artifact:** `desktop/target/release/texworks`

### Windows requirement

`rustup default stable-x86_64-pc-windows-msvc` + **MSVC Build Tools** (`Microsoft.VisualStudio.Workload.VCTools`) + **Windows SDK** for linking. (Or `x86_64-pc-windows-gnu`.) No Node.

### Linux requirement

Any `cc`. No webview/system libs.

## Runtime

A **TeX engine** on `PATH` (same as webapp): `tectonic`, `pdflatex`, `xelatex`, `lualatex`, `latexmk`. `LATEX_COMPILER` overrides.
Gemini key: sidebar (paste / key file) or env `GEMINI_API_KEY` / `GOOGLE_API_KEY`.

## Rebuild after frontend changes

`cargo build --release` re-embeds `webapp/dist`. (`build.rs` creates a placeholder if missing.)
