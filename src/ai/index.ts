import { askGemini } from './gemini';
import { askOpenAI } from './openai';
import { askClaude } from './claude';
import { SYSTEM_PROMPT, type Access, type ProviderId, type Turn } from './types';

export const PROVIDER_NAMES: Record<ProviderId, string> = { gemini: 'Google Gemini', openai: 'OpenAI (ChatGPT)', anthropic: 'Claude (Anthropic)' };

/** The provider is recognised from the fixed start of the key (the key holds no model). */
export function detectProvider(key: string): ProviderId | null {
  const k = key.trim();
  if (k.startsWith('AQ.') || k.startsWith('AIza')) return 'gemini';
  if (k.startsWith('sk-ant-')) return 'anthropic';
  if (k.startsWith('sk-')) return 'openai';
  return null;
}

/** keep the conversation short: enough for follow-up questions, cheap and fast */
const recent = (turns: Turn[]) => {
  const t = turns.slice(-20);
  while (t.length && t[0].role !== 'user') t.shift();
  return t;
};

export async function ask(access: Access, turns: Turn[], signal: AbortSignal | undefined, onModel: (m: string) => void): Promise<string> {
  const conv = recent(turns);
  if (access.provider === 'gemini') return askGemini(access.key, access.model, SYSTEM_PROMPT, conv, signal, onModel);
  if (access.provider === 'openai') return askOpenAI(access.key, access.model, SYSTEM_PROMPT, conv, signal, onModel);
  return askClaude(access.key, SYSTEM_PROMPT, conv, signal, onModel);
}
