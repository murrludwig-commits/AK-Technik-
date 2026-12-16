/** Daten, die zwischen Server und Chat-Oberfläche ausgetauscht werden. */
export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "note";
  text: string;
  /** Antwortknöpfe (Befehlsmodus): Antippen sendet den Text als nächste Nachricht */
  choices?: string[];
}

export interface ChatProposal {
  id: string;
  summary: string;
  status: "vorgeschlagen" | "ausgefuehrt" | "abgelehnt" | "fehlgeschlagen";
  message?: string;
  link?: string;
}

export interface AiStatus {
  enabled: boolean;
  name: string;
  allowed: boolean;
  limit: number | null;
  used: number;
  remaining: number | null;
  busy: boolean;
  busy_until: string | null;
  quota_blocked: boolean;
  quota_until: string | null;
  quota_message: string | null;
}

export interface AskResult {
  ok: boolean;
  conversationId: string | null;
  messages: ChatMessage[];
  proposals: ChatProposal[];
  error?: string;
  /** „limit“, „busy“, „quota“ oder „other“ – steuert die Art der Warnung */
  errorKind?: "limit" | "busy" | "quota" | "off" | "other";
  status?: AiStatus;
  /** Befehlsmodus: Signalpult-Befehl, den der Browser ausführt */
  sound?: { action: SoundCommand; code: string };
  /** „befehle“ oder „ki“ */
  mode?: "befehle" | "ki";
}

export type SoundCommand =
  | { cmd: "play"; name: string }
  | { cmd: "stop" }
  | { cmd: "toggle" }
  | { cmd: "next" }
  | { cmd: "goal"; side: "a" | "b"; minus: boolean };

/** Fehlermeldung der Datenbank einer Warnungsart zuordnen. */
export function classifyAiError(message: string): AskResult["errorKind"] {
  if (/Tageslimit/i.test(message)) return "limit";
  if (/gerade von jemand anderem/i.test(message)) return "busy";
  if (/Kontingent/i.test(message)) return "quota";
  if (/ausgeschaltet/i.test(message)) return "off";
  return "other";
}

/** Hinweise im Verlauf (z. B. „Aktion ausgeführt“) sind als Benutzer-Nachricht mit diesem Präfix gespeichert. */
export const NOTE_PREFIX = "[Systemhinweis] ";
