// KI-Dokumentenanalyse und -Sortierung.
import type { FileItem, Folder } from "../types";
import { folderPath } from "../files";
import { blobToAttachment, extractJson, runAI } from "./providers";

export interface FileSuggestion {
  summary: string;
  tags: string[];
  folder: string; // Pfad, z. B. "Verträge / 2026"
  issues: string[];
}

export async function aiAnalyzeFile(f: FileItem, folders: Folder[]): Promise<FileSuggestion> {
  const existing = folders.map((x) => folderPath(folders, x.id)).filter(Boolean);
  const canAttach = (f.mime.startsWith("image/") || f.mime === "application/pdf") && f.size < 25 * 1024 * 1024;
  const text = (f.text ?? "").slice(0, 30000);
  if (!canAttach && !text) throw new Error("Für diese Datei konnte kein Inhalt gelesen werden (z. B. altes .doc-Format). Bitte als PDF oder DOCX speichern.");
  const res = await runAI("documents", {
    system: "Du analysierst Dokumente für eine Veranstaltungsplanung. Antworte nur mit JSON, auf Deutsch, ohne Fakten zu erfinden.",
    json: true,
    messages: [
      {
        role: "user",
        content: `Datei: ${f.name}\nVorhandene Ordner: ${existing.join("; ") || "keine"}\n${text && !canAttach ? `Inhalt:\n${text}\n` : ""}
Aufgabe: Fasse den Inhalt in 2–4 Sätzen zusammen, schlage 2–6 kurze Schlagwörter vor, einen passenden Ordnerpfad (bevorzugt vorhandene, sonst neu, Ebenen mit " / " getrennt) und nenne erkennbare Fehler, Widersprüche oder Fristen.
JSON: {"summary":"…","tags":["…"],"folder":"…","issues":["…"]}`,
        attachments: canAttach ? [await blobToAttachment(f.blob, f.name)] : undefined,
      },
    ],
  });
  const o = extractJson<Partial<FileSuggestion>>(res);
  return {
    summary: String(o.summary ?? ""),
    tags: Array.isArray(o.tags) ? o.tags.map(String).slice(0, 8) : [],
    folder: String(o.folder ?? "").trim(),
    issues: Array.isArray(o.issues) ? o.issues.map(String) : [],
  };
}
