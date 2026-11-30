/**
 * Generates PNG app icons with no external dependencies (pure zlib + CRC32).
 * Run with Bun: `bun run gen-icons`.
 */
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

// --- CRC32 ---------------------------------------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type);
  const out = new Uint8Array(8 + data.length + 4);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  out.set(typeBytes, 4);
  out.set(data, 8);
  const crcInput = new Uint8Array(typeBytes.length + data.length);
  crcInput.set(typeBytes, 0);
  crcInput.set(data, typeBytes.length);
  dv.setUint32(8 + data.length, crc32(crcInput));
  return out;
}

/** Minimal truecolor+alpha PNG. */
function png(width: number, height: number, rgba: Uint8Array): Uint8Array {
  const sig = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width);
  dv.setUint32(4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  // raw scanlines, filter byte 0 per row
  const stride = width * 4;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    raw.set(rgba.subarray(y * stride, y * stride + stride), y * (stride + 1) + 1);
  }
  const idat = deflateSync(raw);
  const parts = [sig, chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", new Uint8Array(0))];
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

// --- drawing -------------------------------------------------------------
type RGB = [number, number, number];

function makeIcon(size: number, maskable = false): Uint8Array {
  const bg: RGB = [0x1e, 0x1e, 0x1e];
  const fg: RGB = [0x7c, 0x9c, 0xff];
  const border: RGB = [0x3a, 0x3a, 0x3a];
  const rgba = new Uint8Array(size * size * 4);
  const pad = maskable ? size * 0.18 : size * 0.08; // maskable safe zone
  const radius = maskable ? size : size * 0.19;

  const set = (x: number, y: number, c: RGB, a = 255) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const i = (y * size + x) * 4;
    rgba[i] = c[0]; rgba[i + 1] = c[1]; rgba[i + 2] = c[2]; rgba[i + 3] = a;
  };

  // background with rounded corners
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const inside = roundedInside(x, y, size, radius);
      set(x, y, inside ? bg : [0, 0, 0], inside ? 255 : 0);
    }
  }

  // Simple Sigma (Σ) glyph drawn as thick polylines.
  const s = (size - 2 * pad) / 100; // unit scale
  const ox = pad, oy = pad;
  const strokes: Array<[number, number, number, number]> = [
    [18, 20, 82, 20], // top bar
    [18, 80, 82, 80], // bottom bar
    [18, 20, 50, 50], // upper diagonal
    [50, 50, 18, 80], // lower diagonal
    [50, 50, 82, 50], // middle notch
  ];
  const thickness = Math.max(1, size * 0.055);
  for (const [x1, y1, x2, y2] of strokes) {
    drawLine(rgba, size, ox + x1 * s, oy + y1 * s, ox + x2 * s, oy + y2 * s, thickness, fg);
  }

  return png(size, size, rgba);
}

function roundedInside(x: number, y: number, size: number, radius: number): boolean {
  const cx = Math.min(x, size - 1 - x);
  const cy = Math.min(y, size - 1 - y);
  if (cx >= radius || cy >= radius) return true;
  const dx = radius - cx, dy = radius - cy;
  return dx * dx + dy * dy <= radius * radius;
}

function drawLine(
  rgba: Uint8Array, size: number,
  x1: number, y1: number, x2: number, y2: number,
  thickness: number, c: RGB
) {
  const steps = Math.ceil(Math.hypot(x2 - x1, y2 - y1)) * 2;
  const r = thickness / 2;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = x1 + (x2 - x1) * t, y = y1 + (y2 - y1) * t;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r * r) continue;
        const px = Math.round(x + dx), py = Math.round(y + dy);
        if (px < 0 || py < 0 || px >= size || py >= size) continue;
        const idx = (py * size + px) * 4;
        // keep transparency where background is transparent
        if (rgba[idx + 3] === 0) continue;
        rgba[idx] = c[0]; rgba[idx + 1] = c[1]; rgba[idx + 2] = c[2]; rgba[idx + 3] = 255;
      }
    }
  }
}

// --- main ----------------------------------------------------------------
const here = path.dirname(fileURLToPath(import.meta.url));
const iconsDir = path.resolve(here, "..", "public", "icons");
mkdirSync(iconsDir, { recursive: true });

writeFileSync(path.join(iconsDir, "icon-192.png"), makeIcon(192));
writeFileSync(path.join(iconsDir, "icon-512.png"), makeIcon(512));
writeFileSync(path.join(iconsDir, "icon-512-maskable.png"), makeIcon(512, true));
writeFileSync(path.join(iconsDir, "apple-touch-icon.png"), makeIcon(180));

console.log("Generated icons in", iconsDir);
