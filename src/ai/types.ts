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
  if (outer) (outer.aborted ? onOuter() : outer.addEventListener('abort', onOuter, { once: true }));
  return {
    signal: ctl.signal,
    done: () => (clearTimeout(t), outer?.removeEventListener('abort', onOuter)),
    timedOut: () => ctl.signal.aborted && !outer?.aborted,
  };
}

export const SYSTEM_PROMPT =
  'Du bist die KI von AK-Technik: hilfsbereit, freundlich und genau. Antworte auf Deutsch, außer man schreibt dich in einer anderen Sprache an. Antworte so kurz wie möglich und so ausführlich wie nötig. Wenn du etwas nicht sicher weißt, sag das ehrlich.';
