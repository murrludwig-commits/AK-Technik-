import "server-only";

/** Ein Teil einer Gemini-Nachricht. Unbekannte Felder (z. B. thoughtSignature) bleiben erhalten. */
export type GeminiPart = {
  text?: string;
  functionCall?: { name: string; args?: Record<string, unknown>; id?: string };
  functionResponse?: { name: string; response: Record<string, unknown>; id?: string };
  inlineData?: { mimeType: string; data: string };
  [key: string]: unknown;
};

export interface GeminiContent {
  role: "user" | "model";
  parts: GeminiPart[];
}

export interface FunctionDeclaration {
  name: string;
  description: string;
  parameters: { type: "object"; properties: Record<string, unknown>; required?: string[] };
}

export type GeminiResult =
  | { ok: true; content: GeminiContent; inputTokens: number; outputTokens: number }
  | { ok: false; error: string; quotaExhausted: boolean; status: number };

const BASE = "https://generativelanguage.googleapis.com/v1beta/models";

/** Ein Aufruf von generateContent (REST). Schlüssel kommt aus GEMINI_API_KEY. */
export async function generate(opts: {
  model: string;
  system: string;
  contents: GeminiContent[];
  tools: FunctionDeclaration[];
  fetchImpl?: typeof fetch;
}): Promise<GeminiResult> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return { ok: false, error: "Der Gemini-Schlüssel (GEMINI_API_KEY) ist nicht eingerichtet.", quotaExhausted: false, status: 0 };
  if (!/^[a-z0-9.\-]{3,60}$/.test(opts.model)) return { ok: false, error: "Ungültiger Modellname.", quotaExhausted: false, status: 0 };

  let res: Response;
  try {
    res = await (opts.fetchImpl ?? fetch)(`${BASE}/${opts.model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: opts.system }] },
        contents: opts.contents,
        tools: opts.tools.length ? [{ functionDeclarations: opts.tools }] : undefined,
        generationConfig: { temperature: 0.3 },
      }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (e) {
    return { ok: false, error: `Google ist nicht erreichbar: ${e instanceof Error ? e.message : String(e)}`, quotaExhausted: false, status: 0 };
  }

  const body = (await res.json().catch(() => ({}))) as {
    candidates?: { content?: GeminiContent; finishReason?: string }[];
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    error?: { code?: number; message?: string; status?: string };
    promptFeedback?: { blockReason?: string };
  };

  if (!res.ok) {
    const status = body.error?.status ?? "";
    const quota = res.status === 429 || res.status === 402 || status === "RESOURCE_EXHAUSTED";
    return { ok: false, error: `${res.status} ${status}: ${body.error?.message ?? "Unbekannter Fehler"}`.slice(0, 400), quotaExhausted: quota, status: res.status };
  }
  const content = body.candidates?.[0]?.content;
  if (!content?.parts?.length) {
    const reason = body.promptFeedback?.blockReason ?? body.candidates?.[0]?.finishReason ?? "keine Antwort";
    return { ok: false, error: `Gemini hat keine Antwort geliefert (${reason}).`, quotaExhausted: false, status: res.status };
  }
  return {
    ok: true,
    content: { role: "model", parts: content.parts },
    inputTokens: body.usageMetadata?.promptTokenCount ?? 0,
    outputTokens: body.usageMetadata?.candidatesTokenCount ?? 0,
  };
}
