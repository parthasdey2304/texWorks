/**
 * Minimal Gemini API client (REST, no SDK). Server-side key handling.
 * API key precedence: explicit key > env GEMINI_API_KEY > GOOGLE_API_KEY > GOOGLE_GENERATIVE_AI_API_KEY.
 */
const BASE = "https://generativelanguage.googleapis.com/v1beta";

export const KEY_ENV_NAME = "GEMINI_API_KEY";

export const DEFAULT_MODELS = [
  { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite" },
  { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash" },
];

export const DEFAULT_MODEL = DEFAULT_MODELS[0].id;

export function serverApiKey(): string | null {
  const k =
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
    null;
  return k && k.trim() ? k.trim() : null;
}

export interface ChatMessage { role: "user" | "model"; text: string }

export interface GenerateOptions {
  model?: string;
  key?: string | null;
  system?: string;
  messages: ChatMessage[];
  temperature?: number;
  maxOutputTokens?: number;
}

export async function generateContent(opts: GenerateOptions): Promise<{ text: string; raw: unknown }> {
  const key = (opts.key && opts.key.trim()) || serverApiKey();
  if (!key) throw new GeminiError("No Gemini API key provided. Set a key or configure " + KEY_ENV_NAME + ".", 401);
  const model = (opts.model || DEFAULT_MODEL).replace(/^models\//, "");
  const contents = opts.messages.map((m) => ({ role: m.role, parts: [{ text: m.text }] }));
  const body: Record<string, unknown> = { contents };
  if (opts.system) body.systemInstruction = { parts: [{ text: opts.system }] };
  body.generationConfig = {
    temperature: opts.temperature ?? 0.4,
    maxOutputTokens: opts.maxOutputTokens ?? 8192,
  };

  const res = await fetch(`${BASE}/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify(body),
  });
  const raw: unknown = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = extractApiError(raw) || `Gemini API error ${res.status}`;
    throw new GeminiError(msg, res.status);
  }
  return { text: extractText(raw), raw };
}

export async function listModels(key?: string | null): Promise<Array<{ id: string; label: string }>> {
  const k = (key && key.trim()) || serverApiKey();
  if (!k) throw new GeminiError("No Gemini API key provided.", 401);
  const out: Array<{ id: string; label: string }> = [];
  let pageToken: string | undefined;
  do {
    const url = new URL(`${BASE}/models`);
    url.searchParams.set("pageSize", "1000");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const res = await fetch(url, { headers: { "x-goog-api-key": k } });
    const raw = (await res.json().catch(() => ({}))) as {
      models?: Array<{ name?: string; displayName?: string; supportedGenerationMethods?: string[] }>;
      nextPageToken?: string;
    };
    if (!res.ok) throw new GeminiError(extractApiError(raw) || `Gemini API error ${res.status}`, res.status);
    for (const m of raw.models ?? []) {
      const id = (m.name ?? "").replace(/^models\//, "");
      if (!id) continue;
      if (m.supportedGenerationMethods && !m.supportedGenerationMethods.includes("generateContent")) continue;
      out.push({ id, label: m.displayName ? `${m.displayName} (${id})` : id });
    }
    pageToken = raw.nextPageToken;
  } while (pageToken);
  return out;
}

export class GeminiError extends Error {
  status: number;
  constructor(message: string, status = 500) { super(message); this.name = "GeminiError"; this.status = status; }
}

function extractText(raw: unknown): string {
  const r = raw as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
  const parts = r?.candidates?.[0]?.content?.parts ?? [];
  return parts.map((p) => p.text ?? "").join("").trim();
}

function extractApiError(raw: unknown): string {
  const r = raw as { error?: { message?: string; status?: string } };
  if (r?.error?.message) return r.error.status ? `${r.error.status}: ${r.error.message}` : r.error.message;
  return "";
}
