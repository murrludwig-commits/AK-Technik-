/** KI mit eigenem Schlüssel auf dem Gerät (übernommen aus der früheren „AK-Technik KI“-Chatseite). */
export type ProviderId = 'gemini' | 'openai' | 'anthropic';

export interface Turn {
  role: 'user' | 'assistant';
  text: string;
}

export interface Access {
  provider: ProviderId;
  key: string;
  /** model that worked last time (chosen automatically) */
  model?: string;
}

/** Error with a message that can be shown to the user as it is. */
export class AiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Abort after `ms` or when `outer` aborts – whichever comes first. */
export function timeoutSignal(ms: number, outer?: AbortSignal) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  const onOuter = () => ctl.abort();
  if (outer?.aborted) onOuter();
  else outer?.addEventListener('abort', onOuter, { once: true });
  return {
    signal: ctl.signal,
    done: () => (clearTimeout(t), outer?.removeEventListener('abort', onOuter)),
    timedOut: () => ctl.signal.aborted && !outer?.aborted,
  };
}
