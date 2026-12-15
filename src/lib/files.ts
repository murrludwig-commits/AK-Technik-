/** Hilfen für die Dateiverwaltung (Konzept §17). */
export { formatSize } from "@/lib/chat";

export const AREAS = [
  { key: "gemeinsam", label: "Gemeinsam (ganzer AK)" },
  { key: "privat", label: "Meine Dateien" },
  { key: "team", label: "Teams" },
  { key: "geteilt", label: "Mit mir geteilt" },
  { key: "favoriten", label: "Favoriten" },
  { key: "papierkorb", label: "Papierkorb" },
] as const;
export type Area = (typeof AREAS)[number]["key"];
export const isArea = (v: string): v is Area => AREAS.some((a) => a.key === v);

export type PreviewKind = "bild" | "pdf" | "audio" | "video" | "text" | "keine";

/** Was kann direkt im Browser angezeigt werden? */
export function previewKind(mime: string | null | undefined, name = ""): PreviewKind {
  const m = (mime ?? "").split(";")[0].toLowerCase();
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (/^image\/(png|jpe?g|gif|webp|svg\+xml)$/.test(m)) return "bild";
  if (m === "application/pdf" || ext === "pdf") return "pdf";
  if (m.startsWith("audio/")) return "audio";
  if (m.startsWith("video/")) return "video";
  if (m.startsWith("text/") || ["txt", "md", "csv", "json", "log"].includes(ext)) return "text";
  return "keine";
}

/** Symbol (Text) für die Dateiart. */
export function fileIcon(mime: string | null | undefined, name = ""): string {
  const k = previewKind(mime, name);
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (k === "bild") return "🖼";
  if (k === "pdf") return "📕";
  if (k === "audio") return "🎵";
  if (k === "video") return "🎬";
  if (["doc", "docx", "odt"].includes(ext)) return "📝";
  if (["xls", "xlsx", "ods", "csv"].includes(ext)) return "📊";
  if (["ppt", "pptx", "odp"].includes(ext)) return "📽";
  if (["zip", "rar", "7z"].includes(ext)) return "🗜";
  return "📄";
}

/** Schlagwörter aus „Licht, Ton; Aula“ */
export function parseTags(input: string): string[] {
  return [...new Set(input.split(/[,;]/).map((t) => t.trim().toLowerCase().slice(0, 30)).filter(Boolean))].slice(0, 20);
}

export interface UploadTarget {
  scope?: "gemeinsam" | "privat" | "team";
  folderId?: string | null;
  teamId?: string | null;
  orderId?: string | null;
  taskId?: string | null;
  itemId?: string | null;
  eventId?: string | null;
}

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
