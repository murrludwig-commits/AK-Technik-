/** Hilfen für Chat und Benachrichtigungen (Konzept §6). */

export const CHAT_KINDS: Record<string, string> = {
  zentral: "AK-Technik-Chat",
  einzel: "Einzelchat",
  gruppe: "Gruppe",
  klasse: "Klassenchat",
  team: "Teamchat",
  auftrag: "Auftragschat",
};

export const MAX_CHAT_FILE = 25 * 1024 * 1024;

/** Erlaubte Dateiarten (wie im Speicher-Bucket). */
export const CHAT_MIME = [
  "image/jpeg", "image/png", "image/webp", "image/gif", "image/heic",
  "application/pdf", "text/plain", "text/csv", "application/zip",
  "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint", "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "audio/webm", "audio/ogg", "audio/mpeg", "audio/mp4", "audio/aac", "audio/wav",
  "video/mp4", "video/webm", "video/quicktime",
];

/** Basis-MIME ohne Parameter („audio/webm;codecs=opus“ → „audio/webm“). */
export function baseMime(m: string): string {
  return m.split(";")[0].trim().toLowerCase();
}

export function isAllowedMime(m: string): boolean {
  return CHAT_MIME.includes(baseMime(m));
}

/** Dateiname für den Speicher: nur sichere Zeichen, Endung bleibt. */
export function safeFileName(name: string): string {
  const cleaned = name.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._]+/, "");
  return (cleaned || "datei").slice(-120);
}

export function formatSize(bytes: number | null | undefined): string {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

export type AttachmentKind = "bild" | "audio" | "video" | "datei";
export function attachmentKind(mime: string | null | undefined): AttachmentKind {
  const m = baseMime(mime ?? "");
  if (m.startsWith("image/") && m !== "image/heic") return "bild";
  if (m.startsWith("audio/")) return "audio";
  if (m.startsWith("video/")) return "video";
  return "datei";
}

/** Erwähnungsvorschläge: Text nach dem letzten „@“ am Wortanfang. */
export function mentionQuery(text: string, caret: number): string | null {
  const before = text.slice(0, caret);
  const m = /(?:^|\s)@([\p{L}\- ]{0,30})$/u.exec(before);
  return m ? m[1] : null;
}

export interface ChatMessage {
  id: string;
  sender_id: string | null;
  body: string;
  reply_to: string | null;
  attachment_path: string | null;
  attachment_name: string | null;
  attachment_mime: string | null;
  attachment_size: number | null;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
  /** Kurzzeitig gültiger Link zur Datei (vom Server erzeugt). */
  url?: string | null;
}
