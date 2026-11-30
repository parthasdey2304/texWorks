/**
 * Bun build script (no node/npm). Bundles the frontend into webapp/dist,
 * copies public assets, and copies the PDF.js worker.
 */
import { cp, mkdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const webappDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(webappDir, "dist");
const publicDir = path.join(webappDir, "public");

// Ensure icons exist.
if (!existsSync(path.join(publicDir, "icons", "icon-192.png"))) {
  console.log("Icons missing; generating…");
  await import("./gen-icons.ts");
}

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

// Copy static public assets (manifest, sw, styles, icons, index.html).
await cp(publicDir, dist, { recursive: true });

// Bundle the app.
const result = await Bun.build({
  entrypoints: [path.join(webappDir, "src", "main.ts")],
  outdir: dist,
  target: "browser",
  format: "esm",
  minify: true,
  sourcemap: "linked",
  naming: "app.[ext]",
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

// Copy PDF.js worker (served at /pdf.worker.min.mjs).
const workerCandidates = [
  path.join(webappDir, "node_modules", "pdfjs-dist", "build", "pdf.worker.min.mjs"),
  path.join(webappDir, "node_modules", "pdfjs-dist", "build", "pdf.worker.mjs"),
];
for (const candidate of workerCandidates) {
  if (existsSync(candidate)) {
    await cp(candidate, path.join(dist, "pdf.worker.min.mjs"));
    break;
  }
}

console.log("Built webapp →", dist);
