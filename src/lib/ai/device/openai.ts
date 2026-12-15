/** OpenAI (ChatGPT) – chat completions; the model is picked from the key's own model list. */
import { AiError, timeoutSignal, type Turn } from './types';

const BASE = 'https://api.openai.com/v1';
const PREFER = [/^gpt-4o-mini$/, /^gpt-[\d.]+-mini$/, /^gpt-4o$/, /^gpt-[\d.]+$/, /^gpt-/];
const NOT_CHAT = /embed|whisper|tts|dall-e|image|audio|moderation|realtime|transcribe|search|instruct/i;

async function apiError(res: Response, what: string) {
  let detail = '';
  try {
    detail = String((await res.json())?.error?.message ?? '').slice(0, 220);
  } catch {
    /* no body */
  }
  if (res.status === 401) return new AiError(401, 'OpenAI lehnt den Schlüssel ab. Prüf ihn.');
  if (res.status === 429) return new AiError(429, `OpenAI lässt gerade keine Anfrage zu (429)${detail ? `: „${detail}“` : ' – Guthaben oder Kontingent prüfen.'}`);
  return new AiError(res.status, `OpenAI meldet einen Fehler bei ${what} (${res.status})${detail ? `: ${detail}` : ''}`);
}

async function pickModel(key: string, signal?: AbortSignal): Promise<string> {
  try {
    const res = await fetch(`${BASE}/models`, { headers: { Authorization: `Bearer ${key}` }, signal });
    if (!res.ok) throw await apiError(res, 'der Modellliste');
    const ids: string[] = ((await res.json())?.data ?? []).map((m: { id: string }) => m.id).filter((id: string) => !NOT_CHAT.test(id));
    for (const re of PREFER) {
      const hit = ids.sort().find((id) => re.test(id));
      if (hit) return hit;
    }
  } catch (e) {
    if (e instanceof AiError && e.status === 401) throw e;
  }
  return 'gpt-4o-mini';
}

export async function askOpenAI(key: string, model: string | undefined, system: string, turns: Turn[], signal: AbortSignal | undefined, onModel: (m: string) => void): Promise<string> {
  const m = model || (await pickModel(key, signal));
  const t = timeoutSignal(60_000, signal);
  let res: Response;
  try {
    res = await fetch(`${BASE}/chat/completions`, {
      method: 'POST',
      signal: t.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: m, messages: [{ role: 'system', content: system }, ...turns.map((x) => ({ role: x.role, content: x.text }))] }),
    });
  } catch (e) {
    if (t.timedOut()) throw new AiError(408, 'OpenAI hat nach 60 Sekunden nicht geantwortet.');
    if (signal?.aborted) throw e;
    throw new AiError(0, 'Keine Verbindung zu OpenAI. Bist du online?');
  } finally {
    t.done();
  }
  if (!res.ok) {
    // the remembered model is gone: pick again once
    if (res.status === 404 && model) return askOpenAI(key, undefined, system, turns, signal, onModel);
    throw await apiError(res, 'der Antwort');
  }
  const text = String((await res.json())?.choices?.[0]?.message?.content ?? '').trim();
  if (!text) throw new AiError(200, 'OpenAI hat keine Antwort geliefert.');
  onModel(m);
  return text;
}
