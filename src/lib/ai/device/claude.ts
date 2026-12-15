/** Anthropic Claude through the official SDK (loaded only when needed). */
import { AiError, type Turn } from './types';

export async function askClaude(key: string, system: string, turns: Turn[], signal: AbortSignal | undefined, onModel: (m: string) => void): Promise<string> {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  type Params = Parameters<InstanceType<typeof Anthropic>['beta']['messages']['create']>[0];
  const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true, maxRetries: 1, timeout: 90_000 });
  try {
    const msg = await client.beta.messages.create(
      {
        model: 'claude-opus-5-5',
        max_tokens: 16000,
        system,
        messages: turns.map((x) => ({ role: x.role, content: x.text })),
        output_config: { effort: 'low' },
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      } as Params,
      { signal },
    );
    if (!('content' in msg)) throw new AiError(200, 'Claude hat keine Antwort geliefert.');
    if (msg.stop_reason === 'refusal') throw new AiError(200, 'Darauf kann Claude leider nicht antworten.');
    onModel(msg.model);
    const text = msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim();
    if (!text) throw new AiError(200, 'Claude hat keine Antwort geliefert.');
    return text;
  } catch (e) {
    if (e instanceof AiError || signal?.aborted) throw e;
    // Typisierte Fehler der Anthropic-Bibliothek (spezifisch vor allgemein)
    if (e instanceof Anthropic.AuthenticationError) throw new AiError(401, 'Claude lehnt den Schlüssel ab. Prüf ihn.');
    if (e instanceof Anthropic.RateLimitError) throw new AiError(429, 'Claude lässt gerade keine Anfrage zu (429) – Kontingent prüfen.');
    if (e instanceof Anthropic.APIError && (e.status === 529 || e.status === 503)) throw new AiError(e.status, 'Claude ist gerade überlastet. Versuch es gleich noch einmal.');
    if (e instanceof Anthropic.APIConnectionError) throw new AiError(0, 'Keine Verbindung zu Claude. Bist du online?');
    const status = e instanceof Anthropic.APIError ? (e.status ?? 0) : 0;
    throw new AiError(status, `Claude meldet einen Fehler${status ? ` (${status})` : ''}: ${(e as Error).message?.slice(0, 160) ?? ''}`);
  }
}
