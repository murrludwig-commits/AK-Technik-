/**
 * Geräte-KI: Der Schlüssel der Person bleibt verschlüsselt auf ihrem Gerät, die Anfrage geht direkt
 * vom Browser zum Anbieter (Google, OpenAI oder Anthropic). Nur im Browser verwenden.
 */
import { askClaude } from './claude';
import { askGemini } from './gemini';
import { askOpenAI } from './openai';
import type { Access, ProviderId, Turn } from './types';

export { AiError } from './types';
export type { Access, ProviderId, Turn } from './types';

export const PROVIDER_NAMES: Record<ProviderId, string> = { gemini: 'Google Gemini', openai: 'OpenAI (ChatGPT)', anthropic: 'Claude (Anthropic)' };

/** Der Anbieter wird am festen Anfang des Schlüssels erkannt. */
export function detectProvider(key: string): ProviderId | null {
  const k = key.trim();
  if (k.startsWith('AQ.') || k.startsWith('AIza')) return 'gemini';
  if (k.startsWith('sk-ant-')) return 'anthropic';
  if (k.startsWith('sk-')) return 'openai';
  return null;
}

/** Gespräch kurz halten: genug für Rückfragen, günstig und schnell. */
export function recentTurns(turns: Turn[]): Turn[] {
  const t = turns.filter((x) => x.text.trim()).slice(-20);
  while (t.length && t[0].role !== 'user') t.shift();
  return t;
}

export async function askDevice(access: Access, system: string, turns: Turn[], signal: AbortSignal | undefined, onModel: (m: string) => void): Promise<string> {
  const conv = recentTurns(turns);
  if (access.provider === 'gemini') return askGemini(access.key, access.model, system, conv, signal, onModel);
  if (access.provider === 'openai') return askOpenAI(access.key, access.model, system, conv, signal, onModel);
  return askClaude(access.key, system, conv, signal, onModel);
}

/** Antwort der KI, die einen App-Befehl auslösen soll: „BEFEHL: …“ (eine Zeile). */
export function commandFrom(answer: string): string | null {
  const m = /^\s*(?:`{1,3})?\s*BEFEHL\s*:\s*(.+?)\s*(?:`{1,3})?\s*$/i.exec(answer.trim());
  if (!m || answer.trim().split('\n').length > 2) return null;
  const c = m[1].trim().replace(/^["„“]|["“”]$/g, '').trim();
  return c.length >= 3 && c.length <= 500 ? c : null;
}
