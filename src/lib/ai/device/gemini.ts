/**
 * Google Gemini through its native API.
 * - Keys: new "AQ.…" keys (since 2026) and older "AIza…" keys, sent in the x-goog-api-key header.
 * - Models change often (e.g. gemini-2.5-flash was shut down on 1 Dec 2026), so no model is
 *   hard-coded: the app asks Google which models the key may use and takes the best one.
 * - Quotas are per model: on 404/429/503 the next model is tried and remembered.
 */
import { AiError, timeoutSignal, type Turn } from './types';

const BASE = 'https://generativelanguage.googleapis.com/v1beta';
/** preferred when Google offers it for the key */
export const PREFERRED = 'gemini-4-flash-lite';
const SKIP = /image|tts|audio|live|embedding|embed|robotics|computer-use|aqa|learnlm|gemma|veo|imagen|native|dialog|research|nano/i;

async function googleError(res: Response) {
  let msg = '';
  try {
    msg = String((await res.json())?.error?.message ?? '');
  } catch {
    /* no JSON body */
  }
  return new AiError(res.status, msg);
}

/** Newest stable Flash first, then Lite / Pro; previews last; the preferred model always first. */
export function rankModels(ids: string[]): string[] {
  const version = (id: string) => parseFloat(/^gemini-(\d+(?:\.\d+)?)/.exec(id)?.[1] ?? '0');
  const kind = (id: string) => (/flash-lite/.test(id) ? 1 : /flash/.test(id) ? 0 : /pro/.test(id) ? 2 : 3);
  const unstable = (id: string) => (/preview|exp|latest|-\d{2}-\d{2}|-\d{3,}/.test(id) ? 1 : 0);
  const pref = (id: string) => (id === PREFERRED ? 0 : 1);
  return [...new Set(ids)].sort((a, b) => pref(a) - pref(b) || unstable(a) - unstable(b) || version(b) - version(a) || kind(a) - kind(b) || a.localeCompare(b));
}

export async function listModels(key: string, signal?: AbortSignal): Promise<string[]> {
  const t = timeoutSignal(15_000, signal);
  let res: Response;
  try {
    res = await fetch(`${BASE}/models?pageSize=1000`, { headers: { 'x-goog-api-key': key }, signal: t.signal });
  } catch {
    if (t.timedOut()) throw new AiError(408, 'Google hat die Modellliste nach 15 Sekunden nicht geliefert.');
    throw new AiError(0, 'Keine Verbindung zu Google. Bist du online?');
  } finally {
    t.done();
  }
  if (!res.ok) throw await googleError(res);
  const j = await res.json();
  const models: { name: string; supportedGenerationMethods?: string[] }[] = j?.models ?? [];
  return rankModels(
    models
      .filter((m) => !m.supportedGenerationMethods || m.supportedGenerationMethods.includes('generateContent'))
      .map((m) => m.name.replace(/^models\//, ''))
      .filter((id) => id.startsWith('gemini-') && !SKIP.test(id)),
  );
}

/** Newer models think before answering; for chat a little thinking is enough (faster, saves quota). */
function thinkingFor(model: string): Record<string, unknown> | undefined {
  const v = parseFloat(/^gemini-(\d+(?:\.\d+)?)/.exec(model)?.[1] ?? '0');
  if (v >= 3) return { thinkingLevel: 'low' };
  if (v >= 2.5 && /flash/.test(model)) return { thinkingBudget: 0 };
  if (v >= 2.5) return { thinkingBudget: 512 };
  return undefined;
}

async function generate(key: string, model: string, system: string, turns: Turn[], signal?: AbortSignal, thinking = true): Promise<string> {
  const think = thinking ? thinkingFor(model) : undefined;
  const t = timeoutSignal(45_000, signal);
  let res: Response;
  try {
    res = await fetch(`${BASE}/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      signal: t.signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: turns.map((x) => ({ role: x.role === 'assistant' ? 'model' : 'user', parts: [{ text: x.text }] })),
        generationConfig: { maxOutputTokens: 4096, ...(think ? { thinkingConfig: think } : {}) },
      }),
    });
  } catch (e) {
    if (t.timedOut()) throw new AiError(408, `Google hat nach 45 Sekunden nicht geantwortet (Modell ${model}).`);
    if (signal?.aborted) throw e;
    throw new AiError(0, 'Keine Verbindung zu Google. Bist du online?');
  } finally {
    t.done();
  }
  if (!res.ok) {
    const err = await googleError(res);
    // a model that does not know the thinking settings: once more without them
    if (think && err.status === 400 && /thinking/i.test(err.message)) return generate(key, model, system, turns, signal, false);
    throw err;
  }
  const j = await res.json();
  const cand = j?.candidates?.[0];
  const text = ((cand?.content?.parts ?? []) as { text?: string; thought?: boolean }[])
    .filter((p) => p.text && !p.thought)
    .map((p) => p.text)
    .join('')
    .trim();
  if (!text) {
    const reason = cand?.finishReason ?? j?.promptFeedback?.blockReason;
    throw new AiError(200, reason ? `Gemini hat keine Antwort geliefert (${reason}).` : 'Gemini hat keine Antwort geliefert.');
  }
  return text;
}

/** worth trying another model: gone (404), quota per model (429), overloaded (503), timeout */
const tryOther = (e: unknown) =>
  e instanceof AiError && (e.status === 404 || e.status === 408 || e.status === 429 || e.status === 503 || (e.status === 400 && /model|not found|not supported|deprecated|no longer/i.test(e.message) && !/api key/i.test(e.message)));

export function explain(e: AiError): string {
  const m = e.message;
  if (e.status === 400 && /api key|API_KEY/i.test(m)) return 'Google lehnt den Schlüssel ab. Prüf ihn (neue Gemini-Schlüssel beginnen mit „AQ.“).';
  if (e.status === 401 || e.status === 403) return `Google lehnt den Schlüssel ab${m ? `: ${m.slice(0, 200)}` : '.'}`;
  if (e.status === 429)
    return `Google lässt gerade keine Anfrage zu (429)${m ? ` und meldet: „${m.slice(0, 260)}“` : '.'} Häufige Ursache: Das Modell hat in der kostenlosen Stufe kein Kontingent (Limit 0) – in AI Studio unter „Usage“ / „Rate limits“ prüfen.`;
  if (e.status === 0 || e.status === 408 || e.status === 200) return m;
  return `Google Gemini meldet einen Fehler (${e.status})${m ? `: ${m.slice(0, 200)}` : ''}`;
}

/**
 * Answer with a working model: the remembered one first; if Google refuses it, fetch the
 * models this key may use and try them (at most 45 s in total). `onModel` reports the one that worked.
 */
export async function askGemini(key: string, model: string | undefined, system: string, turns: Turn[], signal: AbortSignal | undefined, onModel: (m: string) => void): Promise<string> {
  const tried = new Set<string>();
  const deadline = Date.now() + 45_000;
  let last: AiError | null = null;
  const fail = (e: unknown): never => {
    if (e instanceof AiError) throw new AiError(e.status, explain(e));
    throw e;
  };
  const attempt = async (m: string) => {
    tried.add(m);
    const out = await generate(key, m, system, turns, signal);
    onModel(m);
    return out;
  };
  if (model) {
    try {
      return await attempt(model);
    } catch (e) {
      if (signal?.aborted || !tryOther(e)) fail(e);
      last = e as AiError;
    }
  }
  let models: string[];
  try {
    models = await listModels(key, signal);
  } catch (e) {
    return fail(last ?? e);
  }
  for (const m of models.filter((x) => !tried.has(x)).slice(0, 8)) {
    if (Date.now() > deadline) break;
    try {
      return await attempt(m);
    } catch (e) {
      if (signal?.aborted || !tryOther(e)) fail(e);
      if (!last || (e as AiError).status === 429) last = e as AiError;
    }
  }
  if (last) fail(last);
  throw new AiError(404, 'Google bietet für diesen Schlüssel gerade kein passendes Gemini-Modell an.');
}
