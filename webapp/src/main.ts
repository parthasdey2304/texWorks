import { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { acceptCompletion, autocompletion, closeBrackets } from "@codemirror/autocomplete";
import { insertTab } from "@codemirror/commands";
import { StreamLanguage } from "@codemirror/language";
import { stex } from "@codemirror/legacy-modes/mode/stex";
import { oneDark } from "@codemirror/theme-one-dark";
import { basicSetup } from "codemirror";
import * as pdfjs from "pdfjs-dist";
import { latexCompletionSource } from "./latex-completions.ts";

// ---------------------------------------------------------------------------
// Types & config
// ---------------------------------------------------------------------------
interface AppConfig {
  mode: "web" | "desktop";
  hasServerKey: boolean;   // server already has a Gemini key (env)
  requiresKey: boolean;    // frontend must collect a key
  keyEnvName: string;      // env var name on server (for display)
  models: ModelInfo[];     // suggested models
  defaultModel: string;
  latexEngine: string | null;
  version: string;
}
interface ModelInfo { id: string; label: string }

const DEFAULT_MODELS: ModelInfo[] = [
  { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite" },
  { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash" },
];

// ---------------------------------------------------------------------------
// DOM
// ---------------------------------------------------------------------------
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const statusEl = $("status");
const logEl = $("latexLog");
const pagesEl = $("pdfPages");
const scrollEl = $("pdfScroll");
const downloadEl = $<HTMLAnchorElement>("downloadPdf");
const modeBadge = $("modeBadge");

// ---------------------------------------------------------------------------
// Editor
// ---------------------------------------------------------------------------
const DEFAULT_DOC = `\\documentclass{article}
\\usepackage{amsmath}
\\usepackage{amssymb}

\\title{texWorks}
\\author{You}
\\date{\\today}

\\begin{document}
\\maketitle

\\section{Hello, LaTeX}
This PDF is generated \\emph{in real time}. Start typing on the left and watch
the preview on the right update.

Inline math like $e^{i\\pi} + 1 = 0$ and display math:
\\[
  \\int_{0}^{\\infty} e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}
\\]

\\subsection*{Try autocomplete}
Type a backslash \\verb|\\| and press \\textbf{Tab} to accept a suggestion.

\\end{document}
`;

const latexLanguage = StreamLanguage.define(stex as never);
const STORAGE_DOC = "texworks-doc";
const savedDoc = safeGet(STORAGE_DOC) || DEFAULT_DOC;

const editor = new EditorView({
  parent: $("editor"),
  state: EditorState.create({
    doc: savedDoc,
    extensions: [
      basicSetup,
      latexLanguage,
      oneDark,
      closeBrackets(),
      autocompletion({
        override: [latexCompletionSource],
        activateOnTyping: true,
        closeOnBlur: true,
        maxRenderedOptions: 50,
      }),
      // Tab accepts a completion (VS Code style); falls through otherwise.
      keymap.of([
        { key: "Tab", run: acceptCompletion },
        { key: "Tab", run: insertTab },
        { key: "Mod-s", run: () => { void compileNow(); return true; }, preventDefault: true },
      ]),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) scheduleCompile();
      }),
      EditorView.lineWrapping,
    ],
  }),
});

// ---------------------------------------------------------------------------
// Compile -> PDF
// ---------------------------------------------------------------------------
let compileTimer: number | undefined;
let compileSeq = 0;
let lastPdfUrl: string | null = null;
let zoom = 1;
let fitWidth = true;
let currentBytes: Uint8Array | null = null;

function scheduleCompile() {
  setStatus("editing…", "busy");
  window.clearTimeout(compileTimer);
  compileTimer = window.setTimeout(() => void compileNow(), 300);
}

async function compileNow() {
  const seq = ++compileSeq;
  const source = editor.state.doc.toString();
  safeSet(STORAGE_DOC, source);
  setStatus("compiling…", "busy");
  try {
    const res = await fetch("/api/compile", {
      method: "POST",
      headers: { "content-type": "text/plain; charset=utf-8" },
      body: source,
    });
    const buf = await res.arrayBuffer();
    if (seq !== compileSeq) return; // a newer compile started
    if (!res.ok) {
      const text = new TextDecoder().decode(buf);
      let msg = text;
      try { const j = JSON.parse(text); msg = (j.error || "Compilation failed") + (j.log ? "\n\n" + j.log : ""); } catch { /* raw */ }
      showLog(msg || "Compilation failed");
      setStatus("error", "err");
      return;
    }
    const bytes = new Uint8Array(buf);
    currentBytes = bytes;
    await renderPdf(bytes);
    hideLog();
    setStatus("ready", "ok");
    if (lastPdfUrl) URL.revokeObjectURL(lastPdfUrl);
    lastPdfUrl = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
    downloadEl.href = lastPdfUrl;
    downloadEl.hidden = false;
  } catch (e) {
    if (seq !== compileSeq) return;
    showLog(String(e));
    setStatus("error", "err");
  }
}

// ---------------------------------------------------------------------------
// PDF rendering (PDF.js)
// ---------------------------------------------------------------------------
(pdfjs as unknown as { GlobalWorkerOptions: { workerSrc: string } }).GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

async function renderPdf(bytes: Uint8Array) {
  const prevScrollTop = scrollEl.scrollTop;
  const prevScrollLeft = scrollEl.scrollLeft;
  // pdf.js may detach the buffer; pass a copy.
  const data = bytes.slice(0);
  const doc = await pdfjs.getDocument({ data }).promise;
  const containerWidth = Math.max(200, scrollEl.clientWidth - 32);
  pagesEl.innerHTML = "";

  let displayedScale = zoom;
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const base = page.getViewport({ scale: 1 });
    const scale = fitWidth ? Math.min(2, containerWidth / base.width) * zoom : zoom;
    displayedScale = scale;
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.className = "pdf-page";
    const ctx = canvas.getContext("2d")!;
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    canvas.style.width = `${Math.floor(viewport.width)}px`;
    canvas.style.height = `${Math.floor(viewport.height)}px`;
    pagesEl.appendChild(canvas);
    await page.render({ canvasContext: ctx, viewport }).promise;
  }
  scrollEl.scrollTop = prevScrollTop;
  scrollEl.scrollLeft = prevScrollLeft;
  zoomLabel.textContent = `${Math.round(displayedScale * 100)}%`;
}

const zoomLabel = $("zoomLevel");
$("zoomIn").addEventListener("click", () => { fitWidth = false; zoom = clamp(zoom + 0.15, 0.2, 5); void rerender(); });
$("zoomOut").addEventListener("click", () => { fitWidth = false; zoom = clamp(zoom - 0.15, 0.2, 5); void rerender(); });
$("zoomFit").addEventListener("click", () => { fitWidth = true; zoom = 1; void rerender(); });
async function rerender() { if (currentBytes) await renderPdf(currentBytes); }
function clamp(n: number, lo: number, hi: number) { return Math.max(lo, Math.min(hi, n)); }

$("recompile").addEventListener("click", () => void compileNow());

// Resize splitter
const splitter = $("splitter");
const editorPane = $("editorPane");
let dragging = false;
splitter.addEventListener("pointerdown", (e) => { dragging = true; splitter.setPointerCapture(e.pointerId); });
window.addEventListener("pointermove", (e) => {
  if (!dragging) return;
  const rect = $("layout").getBoundingClientRect();
  const pct = clamp((e.clientX - rect.left) / rect.width, 0.15, 0.85);
  editorPane.style.flex = `0 0 ${pct * 100}%`;
});
window.addEventListener("pointerup", () => { dragging = false; });
window.addEventListener("resize", () => void rerender());

// ---------------------------------------------------------------------------
// Status / log
// ---------------------------------------------------------------------------
function setStatus(text: string, kind: "ok" | "err" | "busy" | "" = "") {
  statusEl.textContent = text;
  statusEl.className = "status " + kind;
}
function showLog(msg: string) { logEl.textContent = msg; logEl.hidden = false; }
function hideLog() { logEl.hidden = true; logEl.textContent = ""; }

// ---------------------------------------------------------------------------
// Gemini sidebar
// ---------------------------------------------------------------------------
const KEY_STORAGE = "gemini_api_key";
const MODEL_STORAGE = "gemini_model";
let appConfig: AppConfig = {
  mode: "web", hasServerKey: false, requiresKey: true, keyEnvName: "GEMINI_API_KEY",
  models: DEFAULT_MODELS, defaultModel: DEFAULT_MODELS[0].id, latexEngine: null, version: "0.1.0",
};

let aiKey = safeGet(KEY_STORAGE) || "";
let aiModel = safeGet(MODEL_STORAGE) || DEFAULT_MODELS[0].id;

async function loadConfig() {
  try {
    const res = await fetch("/api/config");
    if (res.ok) {
      const cfg = await res.json();
      appConfig = { ...appConfig, ...cfg };
      if (cfg.defaultModel) aiModel = safeGet(MODEL_STORAGE) || cfg.defaultModel;
      if (!safeGet(MODEL_STORAGE)) aiModel = cfg.defaultModel || aiModel;
      modeBadge.textContent = appConfig.mode;
    }
  } catch { /* offline; use defaults */ }
  buildSidebar();
}

function buildSidebar() {
  const body = $("aiBody");
  const needsKey = appConfig.requiresKey && !appConfig.hasServerKey;
  body.innerHTML = "";

  // --- API key ---
  const keyField = el("div", "field");
  keyField.innerHTML = `<label for="aiKey">Gemini API key</label>`;
  if (appConfig.mode === "web" || appConfig.hasServerKey) {
    const note = el("div", "hint");
    note.innerHTML = appConfig.hasServerKey
      ? `No key needed here — the server provides it via <code>${escapeHtml(appConfig.keyEnvName)}</code>. You may still paste one to override for your own requests.`
      : `No key needed here — provided by the server environment variable <code>${escapeHtml(appConfig.keyEnvName)}</code> (e.g. set it in Vercel).`;
    keyField.appendChild(note);
  }
  const keyRow = el("div", "row");
  const keyInput = el<HTMLInputElement>("input");
  keyInput.id = "aiKey"; keyInput.type = "password"; keyInput.placeholder = "paste API key";
  keyInput.value = aiKey; keyInput.autocomplete = "off";
  keyInput.addEventListener("input", () => { aiKey = keyInput.value.trim(); safeSet(KEY_STORAGE, aiKey); });
  const fileBtn = el<HTMLButtonElement>("button");
  fileBtn.textContent = "Key file…"; fileBtn.title = "Load API key from a text file";
  const fileInput = el<HTMLInputElement>("input");
  fileInput.type = "file"; fileInput.accept = ".txt,.key,.env,.json,text/plain"; fileInput.hidden = true;
  fileInput.addEventListener("change", async () => {
    const f = fileInput.files?.[0]; if (!f) return;
    const raw = (await f.text()).trim();
    aiKey = extractKey(raw); keyInput.value = aiKey; safeSet(KEY_STORAGE, aiKey);
  });
  fileBtn.addEventListener("click", () => fileInput.click());
  keyRow.appendChild(keyInput); keyRow.appendChild(fileBtn); keyRow.appendChild(fileInput);
  keyField.appendChild(keyRow);
  if (needsKey) {
    const hint = el("div", "hint");
    hint.textContent = appConfig.mode === "web"
      ? "Paste your key, or configure the server environment variable."
      : "Stored locally on this device; sent only to Google's Gemini API.";
    keyField.appendChild(hint);
  }
  body.appendChild(keyField);

  // --- model ---
  const modelField = el("div", "field");
  modelField.innerHTML = `<label for="aiModel">Model</label>`;
  const modelSelect = el<HTMLSelectElement>("select");
  modelSelect.id = "aiModel";
  fillModels(modelSelect);
  modelSelect.addEventListener("change", () => {
    aiModel = modelSelect.value; safeSet(MODEL_STORAGE, aiModel);
    customModel.value = "";
  });
  const customModel = el<HTMLInputElement>("input");
  customModel.placeholder = "or type exact model id"; customModel.value = "";
  customModel.addEventListener("input", () => { if (customModel.value.trim()) { aiModel = customModel.value.trim(); safeSet(MODEL_STORAGE, aiModel); } });
  const refreshBtn = el<HTMLButtonElement>("button"); refreshBtn.textContent = "↻"; refreshBtn.title = "List models from Gemini";
  refreshBtn.addEventListener("click", () => void refreshModels(modelSelect));
  const modelRow = el("div", "row");
  modelRow.appendChild(modelSelect); modelRow.appendChild(refreshBtn);
  modelField.appendChild(modelRow);
  modelField.appendChild(customModel);
  const modelHint = el("div", "hint");
  modelHint.textContent = "Recommended: Gemini 3.5 Flash-Lite, Gemini 3.8 Flash. Exact IDs depend on your Gemini account.";
  modelField.appendChild(modelHint);
  body.appendChild(modelField);

  // --- prompt ---
  const promptField = el("div", "field");
  promptField.innerHTML = `<label for="aiPrompt">Ask Gemini</label>`;
  const prompt = el<HTMLTextAreaElement>("textarea"); prompt.id = "aiPrompt";
  prompt.placeholder = "e.g. “Add a table with 3 columns”, “Fix my LaTeX”, “Explain this equation”…";
  promptField.appendChild(prompt);
  body.appendChild(promptField);

  const scopeField = el("div", "field");
  scopeField.innerHTML = `<label for="aiScope">Context</label>`;
  const scope = el<HTMLSelectElement>("select"); scope.id = "aiScope";
  scope.innerHTML = `
    <option value="document">Whole document</option>
    <option value="selection">Selection only</option>
    <option value="none">No document context</option>`;
  scopeField.appendChild(scope);
  body.appendChild(scopeField);

  const send = el<HTMLButtonElement>("button"); send.textContent = "Send ✦"; send.style.background = "#3b4a7a";
  const actions = el("div", "ai-actions"); actions.appendChild(send);
  body.appendChild(actions);

  const output = el("div", "ai-output"); output.hidden = true;
  const outActions = el("div", "ai-actions");
  outActions.innerHTML = `
    <button data-act="cursor">Insert at cursor</button>
    <button data-act="selection">Replace selection</button>
    <button data-act="document">Replace document</button>
    <button data-act="copy">Copy</button>`;
  body.appendChild(output); body.appendChild(outActions);

  let lastReply = "";

  send.addEventListener("click", async () => {
    const userPrompt = prompt.value.trim();
    if (!userPrompt) return;
    if (appConfig.requiresKey && !appConfig.hasServerKey && !aiKey && appConfig.mode !== "web") {
      output.hidden = false; output.textContent = "Please provide a Gemini API key first."; return;
    }
    output.hidden = false; output.textContent = "…thinking"; send.disabled = true;
    try {
      const scopeVal = scope.value;
      const docText = editor.state.doc.toString();
      const sel = editor.state.sliceDoc(editor.state.selection.main.from, editor.state.selection.main.to);
      let contextText = "";
      if (scopeVal === "document") contextText = docText;
      else if (scopeVal === "selection") contextText = sel || docText;

      const fullPrompt =
        `${userPrompt}\n\n` +
        (contextText ? `--- Current LaTeX ${scopeVal === "selection" ? "selection" : "document"} ---\n${contextText}` : "");

      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: aiModel,
          key: aiKey || undefined,
          system: LATEX_SYSTEM_PROMPT,
          messages: [{ role: "user", text: fullPrompt }],
        }),
      });
      const data = await res.json();
      if (!res.ok) { output.textContent = `Error: ${data.error || res.status}`; return; }
      lastReply = data.text || "";
      output.textContent = lastReply || "(empty response)";
    } catch (e) {
      output.textContent = `Error: ${e}`;
    } finally { send.disabled = false; }
  });

  outActions.addEventListener("click", (e) => {
    const act = (e.target as HTMLElement).getAttribute("data-act");
    if (!act || !lastReply) return;
    const text = stripCodeFences(lastReply);
    if (act === "copy") { void navigator.clipboard?.writeText(lastReply); return; }
    applyToEditor(act, text);
  });
}

const LATEX_SYSTEM_PROMPT =
  "You are an expert LaTeX assistant inside a LaTeX editor. " +
  "Answer concisely. When asked to produce or modify LaTeX, output valid LaTeX only " +
  "(no markdown code fences) unless explanation is explicitly requested. Prefer amsmath. " +
  "Keep the user's preamble and document structure intact when editing a full document.";

function applyToEditor(act: string, text: string) {
  const { from, to } = editor.state.selection.main;
  let range = { from, to, insert: text };
  if (act === "selection") range = { from, to, insert: text };
  else if (act === "cursor") range = { from, to: from, insert: text };
  else if (act === "document") {
    range = { from: 0, to: editor.state.doc.length, insert: text };
  }
  editor.dispatch({ changes: range });
  void compileNow();
}

function fillModels(select: HTMLSelectElement) {
  const models = appConfig.models?.length ? appConfig.models : DEFAULT_MODELS;
  const ids = new Set<string>();
  select.innerHTML = "";
  for (const m of [...models, ...DEFAULT_MODELS]) {
    if (ids.has(m.id)) continue; ids.add(m.id);
    const opt = document.createElement("option"); opt.value = m.id; opt.textContent = m.label || m.id; select.appendChild(opt);
  }
  // ensure current model present
  if (!ids.has(aiModel)) { const o = document.createElement("option"); o.value = aiModel; o.textContent = aiModel; select.appendChild(o); }
  select.value = aiModel;
}

async function refreshModels(select: HTMLSelectElement) {
  try {
    const res = await fetch("/api/models", { headers: aiKey ? { "x-gemini-api-key": aiKey } : {} });
    const data = await res.json();
    if (res.ok && Array.isArray(data.models)) {
      appConfig.models = [...DEFAULT_MODELS, ...data.models];
      fillModels(select);
    }
  } catch { /* ignore */ }
}

function extractKey(raw: string): string {
  // Accept plain key, or KEY=VALUE / JSON containing it.
  const trimmed = raw.trim();
  const envMatch = trimmed.match(/GEMINI_API_KEY\s*=\s*"?([^\s"']+)"?/i) || trimmed.match(/GOOGLE_API_KEY\s*=\s*"?([^\s"']+)"?/i);
  if (envMatch) return envMatch[1];
  try {
    const j = JSON.parse(trimmed);
    if (typeof j === "string") return j;
    for (const k of ["GEMINI_API_KEY", "GOOGLE_API_KEY", "api_key", "apiKey", "key"]) {
      if (typeof j[k] === "string") return j[k];
    }
  } catch { /* not json */ }
  // strip quotes
  return trimmed.replace(/^["']|["']$/g, "");
}

function stripCodeFences(s: string): string {
  const m = s.match(/```(?:latex|tex)?\s*([\s\S]*?)```/);
  return m ? m[1].trim() : s.trim();
}

// sidebar toggle
$("aiToggle").addEventListener("click", () => { const sb = $("sidebar"); sb.hidden = !sb.hidden; });
$("aiClose").addEventListener("click", () => { $("sidebar").hidden = true; });

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  return node;
}
function escapeHtml(s: string) { return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!)); }
function safeGet(k: string) { try { return localStorage.getItem(k); } catch { return null; } }
function safeSet(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* ignore */ } }

// ---------------------------------------------------------------------------
// service worker + boot
// ---------------------------------------------------------------------------
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => { navigator.serviceWorker.register("/sw.js").catch(() => {}); });
}

void loadConfig();
void compileNow();
