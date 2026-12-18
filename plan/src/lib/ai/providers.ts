// Austauschbare KI-Anbieter. Schlüssel kommen ausschließlich aus dem verschlüsselten Gerätespeicher
// (Einstellungen → KI) und stehen nie im Quellcode.
import Anthropic from "@anthropic-ai/sdk";
import { loadSecret } from "../crypto";
import { loadSettings, type AITask, type ProviderConfig } from "../settings";

export interface AIAttachment {
  kind: "image" | "pdf";
  mime: string;
  data: string; // Base64 ohne Präfix
  name: string;
}

export interface AIMessage {
  role: "user" | "assistant";
  content: string;
  attachments?: AIAttachment[];
}

export interface AIRequest {
  system: string;
  messages: AIMessage[];
  maxTokens?: number;
  json?: boolean; // Antwort als JSON erwünscht
}

export class AIUnavailableError extends Error {}

export function isOnline(): boolean {
  return typeof navigator === "undefined" ? true : navigator.onLine;
}

function isLocalUrl(url?: string) {
  return !!url && /^(https?:\/\/)?(localhost|127\.|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(url);
}

export async function providerForTask(task: AITask): Promise<ProviderConfig> {
  const s = await loadSettings();
  const id = s.ai.routing[task];
  const p = s.ai.providers.find((x) => x.id === id && x.enabled) ?? s.ai.providers.find((x) => x.enabled);
  if (!p) throw new AIUnavailableError("Kein KI-Anbieter aktiviert. Bitte unter Einstellungen → KI einrichten.");
  return p;
}

/** Ist für diese Aufgabe eine KI nutzbar? Gibt einen verständlichen Grund zurück, falls nicht. */
export async function aiStatus(task: AITask): Promise<{ ok: boolean; reason?: string; provider?: ProviderConfig }> {
  try {
    const p = await providerForTask(task);
    if (!isOnline() && !isLocalUrl(p.baseUrl))
      return { ok: false, reason: "Offline: Externe KI-Anbieter sind ohne Internetverbindung nicht erreichbar.", provider: p };
    const key = await loadSecret(p.id);
    if (!key && p.kind !== "openai-compatible") return { ok: false, reason: `Kein API-Schlüssel für ${p.label} hinterlegt.`, provider: p };
    return { ok: true, provider: p };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e) };
  }
}

export async function runAI(task: AITask, req: AIRequest): Promise<string> {
  const p = await providerForTask(task);
  return callProvider(p, req);
}

export async function callProvider(p: ProviderConfig, req: AIRequest): Promise<string> {
  const key = (await loadSecret(p.id)) ?? "";
  if (!key && p.kind !== "openai-compatible") throw new AIUnavailableError(`Kein API-Schlüssel für ${p.label} hinterlegt (Einstellungen → KI).`);
  if (!isOnline() && !isLocalUrl(p.baseUrl))
    throw new AIUnavailableError("Keine Internetverbindung. Die KI-Verarbeitung ist offline nicht verfügbar – es wurde nichts verarbeitet.");
  switch (p.kind) {
    case "anthropic":
      return callAnthropic(p, key, req);
    case "openai":
      return callOpenAICompatible("https://api.openai.com/v1", p, key, req);
    case "openai-compatible":
      return callOpenAICompatible((p.baseUrl || "http://localhost:11434/v1").replace(/\/$/, ""), p, key, req);
    case "gemini":
      return callGemini(p, key, req);
  }
}

// ---------- Anthropic Claude (offizielles SDK) ----------

async function callAnthropic(p: ProviderConfig, key: string, req: AIRequest): Promise<string> {
  // Die App läuft nur auf deinem Gerät; der Schlüssel wird direkt an Anthropic gesendet.
  const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
  const messages: Anthropic.Beta.BetaMessageParam[] = req.messages.map((m) => {
    if (m.role === "assistant" || !m.attachments?.length) return { role: m.role, content: m.content || "…" };
    const blocks: Anthropic.Beta.BetaContentBlockParam[] = [];
    for (const a of m.attachments) {
      if (a.kind === "pdf") blocks.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: a.data } });
      else
        blocks.push({
          type: "image",
          source: { type: "base64", media_type: a.mime as "image/png" | "image/jpeg" | "image/webp" | "image/gif", data: a.data },
        });
    }
    blocks.push({ type: "text", text: m.content || "Bitte analysieren." });
    return { role: "user", content: blocks };
  });
  try {
    const stream = client.beta.messages.stream({
      model: p.model || "claude-opus-5-5",
      max_tokens: req.maxTokens ?? 32000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: req.system,
      messages,
    });
    const res = await stream.finalMessage();
    if (res.stop_reason === "refusal") throw new Error("Die Anfrage wurde von Claude abgelehnt.");
    const text = res.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n");
    if (res.stop_reason === "max_tokens") return text + "\n\n[Antwort wurde wegen Längenbegrenzung abgeschnitten]";
    return text;
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new Error("Claude: API-Schlüssel ungültig.");
    if (e instanceof Anthropic.RateLimitError) throw new Error("Claude: Anfragelimit erreicht – bitte später erneut versuchen.");
    if (e instanceof Anthropic.APIConnectionError) throw new Error("Claude ist nicht erreichbar (Netzwerkproblem).");
    if (e instanceof Anthropic.APIError) throw new Error(`Claude-Fehler ${e.status ?? ""}: ${e.message}`);
    throw e;
  }
}

// ---------- OpenAI und OpenAI-kompatible Anbieter (z. B. Ollama, LM Studio im lokalen Netz) ----------

async function callOpenAICompatible(base: string, p: ProviderConfig, key: string, req: AIRequest): Promise<string> {
  const messages: unknown[] = [{ role: "system", content: req.system }];
  for (const m of req.messages) {
    if (!m.attachments?.length) {
      messages.push({ role: m.role, content: m.content });
      continue;
    }
    const parts: unknown[] = [];
    for (const a of m.attachments) {
      if (a.kind === "image") parts.push({ type: "image_url", image_url: { url: `data:${a.mime};base64,${a.data}` } });
      else parts.push({ type: "file", file: { filename: a.name, file_data: `data:application/pdf;base64,${a.data}` } });
    }
    parts.push({ type: "text", text: m.content || "Bitte analysieren." });
    messages.push({ role: m.role, content: parts });
  }
  const body: Record<string, unknown> = { model: p.model, messages };
  if (req.json) body.response_format = { type: "json_object" };
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (key) headers.Authorization = `Bearer ${key}`;
  let res: Response;
  try {
    res = await fetch(`${base}/chat/completions`, { method: "POST", headers, body: JSON.stringify(body) });
  } catch {
    throw new Error(`${p.label} ist nicht erreichbar (${base}).`);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${p.label}-Fehler ${res.status}: ${data?.error?.message ?? res.statusText}`);
  return String(data?.choices?.[0]?.message?.content ?? "");
}

// ---------- Google Gemini ----------

async function callGemini(p: ProviderConfig, key: string, req: AIRequest): Promise<string> {
  const contents = req.messages.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [
      ...(m.attachments ?? []).map((a) => ({ inline_data: { mime_type: a.mime, data: a.data } })),
      { text: m.content || "Bitte analysieren." },
    ],
  }));
  const body: Record<string, unknown> = { system_instruction: { parts: [{ text: req.system }] }, contents };
  if (req.json) body.generationConfig = { responseMimeType: "application/json" };
  let res: Response;
  try {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(p.model)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Gemini ist nicht erreichbar (Netzwerkproblem).");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Gemini-Fehler ${res.status}: ${data?.error?.message ?? res.statusText}`);
  return (data?.candidates?.[0]?.content?.parts ?? []).map((x: { text?: string }) => x.text ?? "").join("");
}

// ---------- Hilfen ----------

/** Holt das erste JSON-Objekt aus einer KI-Antwort (auch wenn es in ```json … ``` steht). */
export function extractJson<T = unknown>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.search(/[[{]/);
  if (start < 0) throw new Error("Die KI hat keine strukturierte Antwort geliefert.");
  const open = candidate[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inStr = false;
  for (let i = start; i < candidate.length; i++) {
    const c = candidate[i];
    if (inStr) {
      if (c === "\\") i++;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close) {
      depth--;
      if (depth === 0) return JSON.parse(candidate.slice(start, i + 1)) as T;
    }
  }
  throw new Error("Die KI-Antwort war unvollständig.");
}

export async function blobToAttachment(blob: Blob, name: string): Promise<AIAttachment> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  const mime = blob.type || (name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "image/png");
  return { kind: mime === "application/pdf" ? "pdf" : "image", mime, data: btoa(s), name };
}

export function dataUrlToAttachment(dataUrl: string, name: string): AIAttachment {
  const m = dataUrl.match(/^data:([^;]+);base64,(.*)$/);
  if (!m) throw new Error("Ungültige Bilddaten.");
  return { kind: m[1] === "application/pdf" ? "pdf" : "image", mime: m[1], data: m[2], name };
}
