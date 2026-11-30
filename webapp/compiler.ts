/**
 * LaTeX -> PDF compiler.
 *
 * Strategy: shell out to a real TeX engine. App stays tiny; we don't bundle TeX.
 * Engine preference (first found wins, fall back on failure), override with env LATEX_COMPILER:
 *   1. `tectonic`  (self-contained, correct)
 *   2. `pdflatex`
 *   3. `xelatex`
 *   4. `lualatex`
 *   5. `latexmk`   (-pdf, multi-pass; needs Perl on MiKTeX)
 * Works with MiKTeX, TeX Live, or tectonic installed on the host.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface CompileResult {
  pdf?: Uint8Array;
  log: string;
  error?: string;
  engine?: string;
}

type Engine = "tectonic" | "latexmk" | "xelatex" | "pdflatex" | "lualatex";

function which(bin: string): string | null {
  // Bun.which mirrors `which`/`where`. Fall back gracefully.
  const bunWhich = (globalThis as { Bun?: { which?: (b: string) => string | null } }).Bun?.which;
  if (bunWhich) return bunWhich(bin);
  return null;
}

// Preference order. We try each available engine and fall back on failure.
// `latexmk` is last because on MiKTeX it needs a separate Perl install.
const ORDER: Engine[] = ["tectonic", "pdflatex", "xelatex", "lualatex", "latexmk"];

export function detectEngine(): { engine: Engine | null; path: string | null } {
  const list = enginesToTry();
  return list[0] ?? { engine: null, path: null };
}

/** Ordered list of engines available on this machine. */
export function enginesToTry(): Array<{ engine: Engine; path: string }> {
  const override = process.env.LATEX_COMPILER?.trim();
  if (override) {
    const found = which(override) || (existsSync(override) ? override : null) || override;
    return [{ engine: engineFromName(override), path: found }];
  }
  const out: Array<{ engine: Engine; path: string }> = [];
  for (const engine of ORDER) {
    const p = which(engine);
    if (p) out.push({ engine, path: p });
  }
  return out;
}

function engineFromName(name: string): Engine {
  const n = name.toLowerCase();
  if (n.includes("tectonic")) return "tectonic";
  if (n.includes("latexmk")) return "latexmk";
  if (n.includes("xelatex")) return "xelatex";
  if (n.includes("lualatex")) return "lualatex";
  return "pdflatex";
}

export function activeEngineName(): string | null {
  const { engine, path } = detectEngine();
  return engine ? `${engine} (${path})` : null;
}

export async function compileLatex(source: string): Promise<CompileResult> {
  const candidates = enginesToTry();
  if (candidates.length === 0) {
    return {
      log: "",
      error:
        "No LaTeX engine found. Install Tectonic, MiKTeX, or TeX Live " +
        "(provides `tectonic`/`pdflatex`/`xelatex`/`lualatex`/`latexmk` on PATH), or set LATEX_COMPILER.",
    };
  }

  const attempts: string[] = [];
  let lastLog = "";
  for (const { engine, path } of candidates) {
    const result = await runEngine(engine, path, source);
    if (result.pdf) return result;
    attempts.push(`[${engine}] ${result.error ?? "failed"}`);
    lastLog = result.log || lastLog;
  }
  return {
    log: lastLog,
    engine: candidates[candidates.length - 1].engine,
    error: `All LaTeX engines failed.\n${attempts.join("\n")}`,
  };
}

async function runEngine(engine: Engine, path: string, source: string): Promise<CompileResult> {
  const dir = mkdtempSync(join(tmpdir(), "texworks-"));
  const texFile = join(dir, "input.tex");
  const outDir = dir; // output next to input
  try {
    writeFileSync(texFile, source, "utf8");
    const args = buildArgs(engine, texFile, outDir);
    const proc = Bun.spawn([path, ...args], {
      cwd: dir,
      stdout: "pipe",
      stderr: "pipe",
      env: { ...process.env, max_print_line: "1000" },
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    const log = (stdout + "\n" + stderr).trim();
    const pdfPath = join(outDir, "input.pdf");
    if (code === 0 && existsSync(pdfPath)) {
      const pdf = new Uint8Array(readFileSync(pdfPath));
      return { pdf, log, engine };
    }
    return { log, engine, error: extractError(log) || `Compilation failed (exit code ${code}).` };
  } catch (e) {
    return { log: "", error: `Failed to run ${engine}: ${String(e)}`, engine };
  } finally {
    try { rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

function buildArgs(engine: Engine, texFile: string, outDir: string): string[] {
  switch (engine) {
    case "tectonic":
      return ["--outdir", outDir, "--keep-logs", "--", texFile];
    case "latexmk":
      return ["-pdf", "-interaction=nonstopmode", "-halt-on-error", "-no-shell-escape", `-outdir=${outDir}`, texFile];
    case "xelatex":
    case "pdflatex":
    case "lualatex":
      return ["-interaction=nonstopmode", "-halt-on-error", "-no-shell-escape", `-output-directory=${outDir}`, texFile];
  }
}

/** Pull the most relevant `! ...` lines out of a TeX log. */
function extractError(log: string): string {
  const lines = log.split(/\r?\n/);
  const errs = lines.filter((l) => l.startsWith("!") || /error/i.test(l));
  if (errs.length) return errs.slice(0, 8).join("\n");
  return lines.slice(-8).join("\n");
}
