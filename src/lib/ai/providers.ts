import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { generate as generateGemini, type FunctionDeclaration, type GeminiContent, type GeminiPart, type GeminiResult } from "./gemini";
import { PROVIDERS, providerInfo, type ProviderKey } from "./provider-info";

/**
 * Einheitlicher Zugang zu allen KI-Anbietern.
 * Intern bleibt der Verlauf im Gemini-Format (parts mit text / functionCall / functionResponse);
 * für die anderen Anbieter wird hin- und zurückübersetzt. Rohdaten eines Anbieters (z. B. Claude-Denkblöcke)
 * werden in `_a` mitgespeichert, damit sie unverändert zurückgeschickt werden können.
 */

export { PROVIDERS, providerInfo, type ProviderKey };

export type AiResult = GeminiResult;

interface GenerateOpts {
  provider: ProviderKey;
  model: string;
  system: string;
  contents: GeminiContent[];
  tools: FunctionDeclaration[];
  fetchImpl?: typeof fetch;
}

export function hasKey(provider: ProviderKey): boolean {
  return Boolean(process.env[providerInfo(provider).envVar]);
}

export function isValidModel(model: string): boolean {
  return /^[A-Za-z0-9._:/\-]{2,100}$/.test(model);
}

export async function generateWith(opts: GenerateOpts): Promise<AiResult> {
  if (!isValidModel(opts.model)) return fail("Ungültiger Modellname.");
  const info = providerInfo(opts.provider);
  if (!process.env[info.envVar]) return fail(`Für ${info.label} ist kein Schlüssel eingerichtet (Umgebungsvariable ${info.envVar}).`);
  switch (opts.provider) {
    case "gemini":
      return generateGemini({ model: opts.model, system: opts.system, contents: stripForGemini(opts.contents), tools: opts.tools, fetchImpl: opts.fetchImpl });
    case "anthropic":
      return generateAnthropic(opts);
    case "openai":
    case "openrouter":
      return generateOpenAi(opts);
  }
}

function fail(error: string, quotaExhausted = false, status = 0): AiResult {
  return { ok: false, error, quotaExhausted, status };
}

/** Teile ohne Gemini-Bedeutung entfernen (Rohdaten anderer Anbieter). */
export function stripForGemini(contents: GeminiContent[]): GeminiContent[] {
  const out: GeminiContent[] = [];
  for (const c of contents) {
    const parts = c.parts
      .map((p) => {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars -- Rohdaten bewusst entfernen
        const { _a, ...rest } = p;
        return rest as GeminiPart;
      })
      .filter((p) => p.text !== undefined || p.functionCall || p.functionResponse || p.inlineData);
    if (parts.length) out.push({ role: c.role, parts });
  }
  return out;
}

/** Vergibt fehlende Kennungen für Werkzeugaufrufe (Gemini liefert nicht immer eine). */
function withCallIds(contents: GeminiContent[]): GeminiContent[] {
  let pending: string[] = [];
  return contents.map((c, ti) => {
    if (c.role === "model") {
      pending = [];
      const parts = c.parts.map((p, pi) => {
        if (!p.functionCall) return p;
        const id = p.functionCall.id || `call_${ti}_${pi}`;
        pending.push(id);
        return { ...p, functionCall: { ...p.functionCall, id } };
      });
      return { role: c.role, parts };
    }
    let k = 0;
    const parts = c.parts.map((p) => {
      if (!p.functionResponse) return p;
      const id = p.functionResponse.id || pending[k] || `call_x_${ti}_${k}`;
      k++;
      return { ...p, functionResponse: { ...p.functionResponse, id } };
    });
    pending = [];
    return { role: c.role, parts };
  });
}

// ===================================================================
// Anthropic (Claude) – offizielles SDK
// ===================================================================

/** Modelle, für die Anthropic eine serverseitige Ausweichlösung bei Ablehnungen anbietet. */
const FALLBACK_MODELS = /^claude-(opus-5-5|opus-5|sonnet-5-5|fable-5-1|fable-5-2)$/;
/** Modelle, die den Parameter „effort“ kennen. */
const EFFORT_MODELS = /^claude-(opus-5(-5)?|sonnet-5(-5)?|haiku-5-5|fable-5(-[12])?|opus-4-[678]|sonnet-4-6)$/;

export function toAnthropicMessages(contents: GeminiContent[]): Anthropic.Beta.BetaMessageParam[] {
  const msgs: Anthropic.Beta.BetaMessageParam[] = [];
  for (const c of withCallIds(contents)) {
    const blocks: Anthropic.Beta.BetaContentBlockParam[] = [];
    if (c.role === "model") {
      for (const p of c.parts) {
        if (p._a && typeof p._a === "object") blocks.push(p._a as Anthropic.Beta.BetaContentBlockParam);
        else if (p.functionCall) blocks.push({ type: "tool_use", id: p.functionCall.id!, name: p.functionCall.name, input: p.functionCall.args ?? {} });
        else if (typeof p.text === "string" && p.text) blocks.push({ type: "text", text: p.text });
      }
    } else {
      const results: Anthropic.Beta.BetaContentBlockParam[] = [];
      for (const p of c.parts) {
        if (p.functionResponse) results.push({ type: "tool_result", tool_use_id: p.functionResponse.id!, content: JSON.stringify(p.functionResponse.response) });
        else if (p.inlineData?.mimeType === "application/pdf") blocks.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: p.inlineData.data } });
        else if (p.inlineData) blocks.push({ type: "image", source: { type: "base64", media_type: p.inlineData.mimeType as "image/png", data: p.inlineData.data } });
        else if (typeof p.text === "string" && p.text) blocks.push({ type: "text", text: p.text });
      }
      blocks.unshift(...results); // Werkzeugergebnisse müssen am Anfang stehen
    }
    if (blocks.length) msgs.push({ role: c.role === "model" ? "assistant" : "user", content: blocks });
  }
  return repairToolPairs(msgs);
}

/** Sorgt dafür, dass jedem tool_use ein tool_result folgt und umgekehrt (z. B. nach gekürztem Verlauf). */
function repairToolPairs(msgs: Anthropic.Beta.BetaMessageParam[]): Anthropic.Beta.BetaMessageParam[] {
  const out: Anthropic.Beta.BetaMessageParam[] = [];
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    const content = Array.isArray(m.content) ? [...m.content] : [];
    if (m.role === "user") {
      const prev = out.at(-1);
      const open = new Set(prev?.role === "assistant" && Array.isArray(prev.content)
        ? prev.content.filter((b) => b.type === "tool_use").map((b) => (b as { id: string }).id) : []);
      const fixed = content.map((b) => b.type === "tool_result" && !open.has(b.tool_use_id)
        ? ({ type: "text", text: `Werkzeugergebnis: ${typeof b.content === "string" ? b.content : ""}` } as Anthropic.Beta.BetaContentBlockParam)
        : b);
      const answered = new Set(fixed.filter((b) => b.type === "tool_result").map((b) => (b as { tool_use_id: string }).tool_use_id));
      const missing = [...open].filter((id) => !answered.has(id)).map((id) => ({ type: "tool_result", tool_use_id: id, content: "Kein Ergebnis." }) as Anthropic.Beta.BetaContentBlockParam);
      out.push({ role: "user", content: [...missing, ...fixed] });
    } else {
      out.push({ role: "assistant", content });
      const next = msgs[i + 1];
      const ids = content.filter((b) => b.type === "tool_use").map((b) => (b as { id: string }).id);
      if (ids.length && (!next || next.role !== "user")) {
        out.push({ role: "user", content: ids.map((id) => ({ type: "tool_result", tool_use_id: id, content: "Kein Ergebnis." }) as Anthropic.Beta.BetaContentBlockParam) });
      }
    }
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out;
}

export function fromAnthropicContent(blocks: Anthropic.Beta.BetaContentBlock[]): GeminiContent {
  const parts: GeminiPart[] = [];
  for (const b of blocks) {
    if (b.type === "text") parts.push({ text: b.text, _a: b });
    else if (b.type === "tool_use") parts.push({ functionCall: { name: b.name, args: (b.input ?? {}) as Record<string, unknown>, id: b.id }, _a: b });
    else parts.push({ _a: b }); // z. B. Denkblöcke – unverändert zurückschicken
  }
  return { role: "model", parts };
}

async function generateAnthropic(opts: GenerateOpts): Promise<AiResult> {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 90_000, fetch: opts.fetchImpl });
  const fallback = FALLBACK_MODELS.test(opts.model);
  try {
    const res = await client.beta.messages.create({
      model: opts.model,
      max_tokens: 16000,
      system: opts.system,
      messages: toAnthropicMessages(opts.contents),
      tools: opts.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters as Anthropic.Beta.BetaTool.InputSchema })),
      ...(EFFORT_MODELS.test(opts.model) ? { output_config: { effort: "low" as const } } : {}),
      ...(fallback ? { betas: ["server-side-fallback-2026-07-01" as Anthropic.Beta.AnthropicBeta], fallbacks: "default" as const } : {}),
    });
    if (res.stop_reason === "refusal") {
      return fail("Claude hat diese Anfrage aus Sicherheitsgründen abgelehnt. Bitte formuliere sie anders.", false, 200);
    }
    const content = fromAnthropicContent(res.content);
    if (!content.parts.some((p) => p.text || p.functionCall)) return fail(`Claude hat keine Antwort geliefert (${res.stop_reason ?? "unbekannt"}).`, false, 200);
    return { ok: true, content, inputTokens: res.usage.input_tokens ?? 0, outputTokens: res.usage.output_tokens ?? 0 };
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return fail(`Claude: Anfragegrenze erreicht (429). ${e.message}`.slice(0, 400), true, 429);
    if (e instanceof Anthropic.AuthenticationError) return fail("Claude: Der Schlüssel (ANTHROPIC_API_KEY) ist ungültig.", false, 401);
    if (e instanceof Anthropic.PermissionDeniedError) return fail(`Claude: Kein Zugriff auf dieses Modell. ${e.message}`.slice(0, 400), false, 403);
    if (e instanceof Anthropic.NotFoundError) return fail(`Claude: Modell „${opts.model}“ nicht gefunden.`, false, 404);
    if (e instanceof Anthropic.BadRequestError) {
      const credit = /credit balance/i.test(e.message);
      return fail(credit ? "Claude: Das Guthaben im Anthropic-Konto ist aufgebraucht." : `Claude: ${e.message}`.slice(0, 400), credit, 400);
    }
    if (e instanceof Anthropic.APIError) return fail(`Claude: Fehler ${e.status ?? ""} ${e.message}`.slice(0, 400), false, e.status ?? 0);
    return fail(`Claude ist nicht erreichbar: ${e instanceof Error ? e.message : String(e)}`);
  }
}

// ===================================================================
// OpenAI und OpenRouter (Chat-Completions-Schnittstelle)
// ===================================================================

type OaMessage =
  | { role: "system" | "user"; content: string | OaUserPart[] }
  | { role: "assistant"; content: string | null; tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[] }
  | { role: "tool"; tool_call_id: string; content: string };
type OaUserPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } }
  | { type: "file"; file: { filename: string; file_data: string } };

export function toOpenAiMessages(system: string, contents: GeminiContent[]): OaMessage[] {
  const msgs: OaMessage[] = [{ role: "system", content: system }];
  let openIds = new Set<string>();
  for (const c of withCallIds(contents)) {
    if (c.role === "model") {
      const text = c.parts.map((p) => (typeof p.text === "string" ? p.text : "")).join("").trim();
      const calls = c.parts.filter((p) => p.functionCall).map((p) => ({
        id: p.functionCall!.id!, type: "function" as const,
        function: { name: p.functionCall!.name, arguments: JSON.stringify(p.functionCall!.args ?? {}) },
      }));
      if (!text && !calls.length) continue;
      msgs.push({ role: "assistant", content: text || null, ...(calls.length ? { tool_calls: calls } : {}) });
      openIds = new Set(calls.map((x) => x.id));
      continue;
    }
    const answered = new Set<string>();
    for (const p of c.parts) {
      if (!p.functionResponse) continue;
      const id = p.functionResponse.id!;
      if (openIds.has(id)) { msgs.push({ role: "tool", tool_call_id: id, content: JSON.stringify(p.functionResponse.response) }); answered.add(id); }
    }
    for (const id of openIds) if (!answered.has(id)) msgs.push({ role: "tool", tool_call_id: id, content: "Kein Ergebnis." });
    openIds = new Set();
    const parts: OaUserPart[] = [];
    for (const p of c.parts) {
      if (p.inlineData?.mimeType === "application/pdf") parts.push({ type: "file", file: { filename: "anhang.pdf", file_data: `data:application/pdf;base64,${p.inlineData.data}` } });
      else if (p.inlineData) parts.push({ type: "image_url", image_url: { url: `data:${p.inlineData.mimeType};base64,${p.inlineData.data}` } });
      else if (typeof p.text === "string" && p.text) parts.push({ type: "text", text: p.text });
    }
    if (parts.length) msgs.push({ role: "user", content: parts.length === 1 && parts[0].type === "text" ? parts[0].text : parts });
  }
  // Offene Werkzeugaufrufe am Ende beantworten (sonst lehnt die Schnittstelle ab)
  for (const id of openIds) msgs.push({ role: "tool", tool_call_id: id, content: "Kein Ergebnis." });
  return msgs;
}

async function generateOpenAi(opts: GenerateOpts): Promise<AiResult> {
  const info = providerInfo(opts.provider);
  const key = process.env[info.envVar]!;
  const url = opts.provider === "openrouter" ? "https://openrouter.ai/api/v1/chat/completions" : "https://api.openai.com/v1/chat/completions";
  let res: Response;
  try {
    res = await (opts.fetchImpl ?? fetch)(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
        ...(opts.provider === "openrouter" ? { "X-Title": "AK Technik Center" } : {}),
      },
      body: JSON.stringify({
        model: opts.model,
        messages: toOpenAiMessages(opts.system, opts.contents),
        ...(opts.tools.length ? { tools: opts.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } })) } : {}),
      }),
      signal: AbortSignal.timeout(90_000),
    });
  } catch (e) {
    return fail(`${info.label} ist nicht erreichbar: ${e instanceof Error ? e.message : String(e)}`);
  }
  const body = (await res.json().catch(() => ({}))) as {
    choices?: { message?: { content?: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[] }; finish_reason?: string }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
    error?: { message?: string; code?: string | number; type?: string };
  };
  if (!res.ok || body.error) {
    const code = String(body.error?.code ?? body.error?.type ?? "");
    const quota = res.status === 429 || res.status === 402 || /insufficient_quota|quota|credits/i.test(code + " " + (body.error?.message ?? ""));
    if (res.status === 401) return fail(`${info.label}: Der Schlüssel (${info.envVar}) ist ungültig.`, false, 401);
    return fail(`${info.label}: ${res.status} ${body.error?.message ?? "Unbekannter Fehler"}`.slice(0, 400), quota, res.status);
  }
  const msg = body.choices?.[0]?.message;
  const parts: GeminiPart[] = [];
  if (msg?.content) parts.push({ text: msg.content });
  for (const tc of msg?.tool_calls ?? []) {
    let args: Record<string, unknown> = {};
    try { args = JSON.parse(tc.function.arguments || "{}") as Record<string, unknown>; } catch { args = {}; }
    parts.push({ functionCall: { name: tc.function.name, args, id: tc.id } });
  }
  if (!parts.length) return fail(`${info.label} hat keine Antwort geliefert (${body.choices?.[0]?.finish_reason ?? "unbekannt"}).`, false, res.status);
  return { ok: true, content: { role: "model", parts }, inputTokens: body.usage?.prompt_tokens ?? 0, outputTokens: body.usage?.completion_tokens ?? 0 };
}

// ===================================================================
// Verfügbare Modelle (echte Liste vom Anbieter, für die Auswahl)
// ===================================================================

export async function listModels(provider: ProviderKey): Promise<{ ok: true; models: string[] } | { ok: false; error: string }> {
  const info = providerInfo(provider);
  const key = process.env[info.envVar];
  if (!key) return { ok: false, error: `Kein Schlüssel (${info.envVar}) eingerichtet.` };
  try {
    if (provider === "anthropic") {
      const client = new Anthropic({ apiKey: key, timeout: 15_000 });
      const ids: string[] = [];
      for await (const m of client.models.list()) ids.push(m.id);
      return { ok: true, models: ids };
    }
    const req: { url: string; headers: Record<string, string> } =
      provider === "gemini" ? { url: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", headers: { "x-goog-api-key": key } }
      : provider === "openai" ? { url: "https://api.openai.com/v1/models", headers: { Authorization: `Bearer ${key}` } }
      : { url: "https://openrouter.ai/api/v1/models", headers: { Authorization: `Bearer ${key}` } };
    const res = await fetch(req.url, { headers: req.headers, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return { ok: false, error: `${info.label}: ${res.status}` };
    const body = (await res.json()) as { models?: { name: string; supportedGenerationMethods?: string[] }[]; data?: { id: string }[] };
    if (provider === "gemini") {
      return { ok: true, models: (body.models ?? []).filter((m) => m.supportedGenerationMethods?.includes("generateContent")).map((m) => m.name.replace(/^models\//, "")) };
    }
    return { ok: true, models: (body.data ?? []).map((m) => m.id).sort() };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

