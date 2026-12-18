// Dateiverwaltung: Hochladen, Versionen, Textextraktion (für Suche und KI), PDF-Seiten als Bilder.
import { strFromU8, unzipSync } from "fflate";
import { db, nowIso, uid } from "./db";
import { logHistory } from "./history";
import { preChangeBackup } from "./backup";
import type { FileItem } from "./types";

export const FILE_KINDS: { label: string; test: (f: Pick<FileItem, "mime" | "name">) => boolean }[] = [
  { label: "PDF", test: (f) => f.mime === "application/pdf" || /\.pdf$/i.test(f.name) },
  { label: "Word", test: (f) => /\.(docx?|odt|rtf)$/i.test(f.name) },
  { label: "Excel", test: (f) => /\.(xlsx?|ods|csv)$/i.test(f.name) },
  { label: "PowerPoint", test: (f) => /\.(pptx?|odp)$/i.test(f.name) },
  { label: "Text", test: (f) => f.mime.startsWith("text/") || /\.(txt|md|json)$/i.test(f.name) },
  { label: "Bild", test: (f) => f.mime.startsWith("image/") },
];

export function fileKind(f: Pick<FileItem, "mime" | "name">): string {
  return FILE_KINDS.find((k) => k.test(f))?.label ?? "Sonstige";
}

export function isEditableText(f: Pick<FileItem, "mime" | "name">): boolean {
  return f.mime.startsWith("text/") || /\.(txt|md|csv|json)$/i.test(f.name);
}

let pdfjsPromise: Promise<typeof import("pdfjs-dist")> | null = null;
async function pdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const lib = await import("pdfjs-dist");
      const worker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
      lib.GlobalWorkerOptions.workerSrc = worker;
      return lib;
    })();
  }
  return pdfjsPromise;
}

export async function extractPdfText(blob: Blob, maxPages = 50): Promise<string> {
  const lib = await pdfjs();
  const doc = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
  const parts: string[] = [];
  for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    parts.push(tc.items.map((it) => ("str" in it ? it.str : "")).join(" "));
  }
  return parts.join("\n\n");
}

/** Rendert PDF-Seiten als PNG-DataURLs (z. B. Grundriss-PDFs für die KI-Analyse). */
export async function renderPdfPages(blob: Blob, maxPages = 4, scale = 1.6): Promise<string[]> {
  const lib = await pdfjs();
  const doc = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
  const out: string[] = [];
  for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) {
    const page = await doc.getPage(i);
    const vp = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = vp.width;
    canvas.height = vp.height;
    await page.render({ canvas, canvasContext: canvas.getContext("2d")!, viewport: vp }).promise;
    out.push(canvas.toDataURL("image/png"));
  }
  return out;
}

function xmlText(xml: string): string {
  return xml
    .replace(/<\/w:p>|<\/a:p>|<\/row>/g, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s+/g, "\n")
    .trim();
}

/** Text aus Office-Dateien (DOCX, XLSX, PPTX) lesen – sie sind ZIP-Archive mit XML. */
export async function extractOfficeText(blob: Blob, name: string): Promise<string> {
  const zip = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const lower = name.toLowerCase();
  const pick = (re: RegExp) =>
    Object.keys(zip)
      .filter((k) => re.test(k))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (lower.endsWith(".docx")) return xmlText(strFromU8(zip["word/document.xml"] ?? new Uint8Array()));
  if (lower.endsWith(".pptx")) return pick(/^ppt\/slides\/slide\d+\.xml$/).map((k, i) => `Folie ${i + 1}:\n` + xmlText(strFromU8(zip[k]))).join("\n\n");
  if (lower.endsWith(".xlsx")) {
    const shared = zip["xl/sharedStrings.xml"] ? xmlText(strFromU8(zip["xl/sharedStrings.xml"])) : "";
    return shared;
  }
  return "";
}

export async function extractText(blob: Blob, name: string, mime: string): Promise<string> {
  try {
    if (mime === "application/pdf" || /\.pdf$/i.test(name)) return await extractPdfText(blob);
    if (/\.(docx|pptx|xlsx)$/i.test(name)) return await extractOfficeText(blob, name);
    if (mime.startsWith("text/") || /\.(txt|md|csv|json)$/i.test(name)) return await blob.text();
  } catch (e) {
    console.warn("Textextraktion fehlgeschlagen", e);
  }
  return "";
}

function guessMime(name: string, type: string): string {
  if (type) return type;
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  const map: Record<string, string> = {
    pdf: "application/pdf",
    txt: "text/plain",
    md: "text/markdown",
    csv: "text/csv",
    json: "application/json",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  };
  return map[ext] ?? "application/octet-stream";
}

export async function addFile(file: Blob, name: string, opts: Partial<FileItem> = {}): Promise<FileItem> {
  const mime = guessMime(name, file.type);
  const now = nowIso();
  const item: FileItem = {
    id: uid(),
    name,
    mime,
    size: file.size,
    folderId: null,
    tags: [],
    eventIds: [],
    blob: file,
    version: 1,
    favorite: false,
    createdAt: now,
    updatedAt: now,
    ...opts,
  };
  item.text = await extractText(file, name, mime);
  await db.files.add(item);
  await logHistory({ entity: "file", entityId: item.id, action: "create", label: `Datei hinzugefügt: ${name}`, source: "user", after: item });
  return item;
}

/** Neue Version einer Datei speichern; die alte Version bleibt in der Versionshistorie. */
export async function saveNewVersion(id: string, blob: Blob, note = "", newName?: string): Promise<FileItem> {
  const cur = await db.files.get(id);
  if (!cur) throw new Error("Datei nicht gefunden.");
  await db.fileVersions.add({ id: uid(), fileId: id, version: cur.version, name: cur.name, blob: cur.blob, createdAt: cur.updatedAt, note: note || "Ältere Version" });
  const name = newName ?? cur.name;
  const after: FileItem = {
    ...cur,
    name,
    blob,
    size: blob.size,
    mime: guessMime(name, blob.type || cur.mime),
    version: cur.version + 1,
    text: await extractText(blob, name, blob.type || cur.mime),
    updatedAt: nowIso(),
  };
  await db.files.put(after);
  await logHistory({ entity: "file", entityId: id, action: "update", label: `Neue Version (v${after.version}): ${name}`, source: "user", before: cur, after });
  return after;
}

export async function restoreVersion(versionId: string): Promise<void> {
  const v = await db.fileVersions.get(versionId);
  if (!v) throw new Error("Version nicht gefunden.");
  await saveNewVersion(v.fileId, v.blob, `Wiederhergestellt aus v${v.version}`, v.name);
}

export async function updateFileMeta(id: string, patch: Partial<FileItem>, source: "user" | "ai" = "user") {
  const before = await db.files.get(id);
  if (!before) return;
  const after = { ...before, ...patch, updatedAt: nowIso() };
  await db.files.put(after);
  await logHistory({ entity: "file", entityId: id, action: "update", label: `Datei geändert: ${after.name}`, source, before, after });
}

export async function trashFiles(ids: string[]) {
  await preChangeBackup(`${ids.length} Datei(en) löschen`);
  for (const id of ids) {
    const before = await db.files.get(id);
    if (!before) continue;
    await db.files.update(id, { deletedAt: nowIso() });
    await logHistory({ entity: "file", entityId: id, action: "delete", label: `Datei gelöscht: ${before.name}`, source: "user", before, important: true });
  }
}

export async function createDocx(title: string, body: string): Promise<Blob> {
  const { Document, Packer, Paragraph, HeadingLevel, TextRun } = await import("docx");
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(title)] }),
          ...body.split("\n").map((line) => new Paragraph({ children: [new TextRun(line)] })),
        ],
      },
    ],
  });
  return Packer.toBlob(doc);
}

/** Ordnerpfad als Text (z. B. „Verträge / 2026“). */
export function folderPath(folders: { id: string; name: string; parentId: string | null }[], id: string | null): string {
  const parts: string[] = [];
  let cur = folders.find((f) => f.id === id);
  let guard = 0;
  while (cur && guard++ < 50) {
    parts.unshift(cur.name);
    cur = folders.find((f) => f.id === cur!.parentId);
  }
  return parts.join(" / ");
}
