/**
 * Telefonie ohne Zusatzdienst: Die Geräte verbinden sich direkt (WebRTC).
 * Öffentliche STUN-Server helfen, die eigene Adresse herauszufinden. Ohne
 * TURN-Relais klappt die Verbindung in manchen Netzen nicht (strenge Firewalls).
 */
export const ICE_SERVERS: RTCIceServer[] = [
  { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
  { urls: "stun:stun.cloudflare.com:3478" },
];

export const MAX_CALL_PARTICIPANTS = 6;
/** So lange klingelt es, bevor der Anruf als verpasst gilt. */
export const RING_SECONDS = 45;

export type CallParticipantState = "klingelt" | "verbunden" | "abgelehnt" | "verpasst" | "verlassen" | "besetzt";
export type Availability = "erreichbar" | "beschaeftigt" | "nicht_stoeren";

export interface CallParticipant { id: string; name: string; state: CallParticipantState }
export interface CallInfo {
  id: string;
  video: boolean;
  started_by: string;
  caller: string;
  started_at: string;
  answered_at: string | null;
  ended_at: string | null;
  title: string | null;
  conversation_id: string | null;
  participants: CallParticipant[];
}

/** Wer startet die Verbindung? Immer der mit der „größeren“ ID – so gibt es nie zwei Angebote gleichzeitig. */
export function shouldOffer(me: string, other: string): boolean {
  return me > other;
}

export const PARTICIPANT_STATE_LABEL: Record<CallParticipantState, string> = {
  klingelt: "Klingelt …",
  verbunden: "Verbunden",
  abgelehnt: "Abgelehnt",
  verpasst: "Nicht erreicht",
  verlassen: "Aufgelegt",
  besetzt: "Besetzt",
};

export const AVAILABILITY_LABEL: Record<Availability, string> = {
  erreichbar: "Erreichbar",
  beschaeftigt: "Beschäftigt",
  nicht_stoeren: "Nicht stören",
};

/** Dauer als „m:ss“ bzw. „h:mm:ss“. */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/** Kurzbeschreibung für den Anrufverlauf. */
export function historyLabel(c: { outgoing: boolean; my_state: string; answered_at: string | null; ended_at: string | null; started_at: string }): { text: string; missed: boolean } {
  if (!c.outgoing && (c.my_state === "verpasst" || c.my_state === "besetzt")) return { text: "Verpasst", missed: true };
  if (!c.outgoing && c.my_state === "abgelehnt") return { text: "Abgelehnt", missed: false };
  if (!c.answered_at) return { text: c.outgoing ? "Nicht angenommen" : "Verpasst", missed: !c.outgoing };
  if (!c.ended_at) return { text: "Läuft gerade", missed: false };
  const secs = (Date.parse(c.ended_at) - Date.parse(c.answered_at)) / 1000;
  return { text: `${c.outgoing ? "Ausgehend" : "Eingehend"} · ${formatDuration(secs)}`, missed: false };
}
