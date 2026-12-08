/**
 * Text answers from Google's Gemini, for the jobs that used to call Claude
 * through the app's own Anthropic account (which ran out of credit in late
 * November and took the lead prices with it).
 *
 * GEMINI_API_KEY (or GOOGLE_AI_API_KEY) is the AI Studio key the lit-up
 * house pictures already use. GEMINI_TEXT_MODEL picks the model; when it is
 * not set, or Google says a model is gone (404), the next one on the list is
 * tried, and the first that answers is remembered for the rest of the run.
 */

export function geminiKey(): string {
  return process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY || "";
}

export const isGeminiConfigured = () => Boolean(geminiKey());

const FALLBACK_MODELS = ["gemini-3.7-flash", "gemini-3.6-flash", "gemini-3.5-flash", "gemini-3-flash", "gemini-flash-latest"];

let workingModel: string | null = null;

function modelsToTry(): string[] {
  const asked = (process.env.GEMINI_TEXT_MODEL ?? "").trim();
  const list = [workingModel, asked, ...FALLBACK_MODELS].filter((m): m is string => Boolean(m));
  return Array.from(new Set(list));
}

/** The text of Gemini's first answer, or null when it gave none. */
export function geminiText(payload: unknown): string | null {
  const candidates = (payload as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] } | null)?.candidates;
  const parts = candidates?.[0]?.content?.parts ?? [];
  const text = parts
    .filter((p) => typeof p.text === "string" && !p.thought)
    .map((p) => p.text)
    .join("")
    .trim();
  return text || null;
}

/**
 * One question, one JSON answer. Throws when no model answers, so the
 * caller can fall back to something that needs no AI.
 */
export async function askGeminiJson(
  system: string,
  user: string,
  options: { timeoutMs?: number; maxOutputTokens?: number; images?: { data: string; mimeType: string }[] } = {}
): Promise<string> {
  const key = geminiKey();
  if (!key) throw new Error("GEMINI_API_KEY is not set.");
  let lastError = "no model tried";
  for (const model of modelsToTry()) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }, ...(options.images ?? []).map((i) => ({ inline_data: { mime_type: i.mimeType, data: i.data } }))] }],
        generationConfig: { responseMimeType: "application/json", temperature: 0.3, maxOutputTokens: options.maxOutputTokens ?? 1200 },
      }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 20_000),
    });
    const payload = await res.json().catch(() => null);
    if (res.status === 404 || res.status === 400) {
      // Model gone or not offered to this key: try the next one.
      lastError = `Gemini ${res.status} on ${model}: ${JSON.stringify(payload).slice(0, 160)}`;
      continue;
    }
    if (!res.ok) throw new Error(`Gemini ${res.status} on ${model}: ${JSON.stringify(payload).slice(0, 200)}`);
    const text = geminiText(payload);
    if (!text) throw new Error(`Gemini gave no answer on ${model}.`);
    workingModel = model;
    return text;
  }
  throw new Error(lastError);
}
