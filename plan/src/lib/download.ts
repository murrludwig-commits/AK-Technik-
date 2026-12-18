// Herunterladen und Teilen (Teilen-Menü: auf iPad u. a. AirDrop, Dateien-App, USB-Stick).
import { zipSync } from "fflate";
import { ARTIFACT_EXTENSIONS, getDownloads, inArtifact } from "./platform";
import { toast } from "./toast";

function browserDownload(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Datei speichern. Im claude.ai-Artefakt über die Download-Funktion von claude.ai (mit Bestätigung);
 * nicht zugelassene Dateitypen (z. B. Backups, GLB) werden dort verlustfrei in eine ZIP-Datei verpackt.
 */
export async function downloadBlob(name: string, blob: Blob): Promise<void> {
  if (!inArtifact()) return browserDownload(name, blob);
  const dl = await getDownloads();
  if (!dl) {
    toast("Speichern ist in dieser Ansicht nicht möglich. Artefakt auf claude.ai im Browser öffnen.", "warning");
    return;
  }
  let filename = name;
  let data: Blob = blob;
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (!ARTIFACT_EXTENSIONS.has(ext)) {
    const zipped = zipSync({ [name]: new Uint8Array(await blob.arrayBuffer()) }, { level: 0 });
    data = new Blob([zipped as BlobPart], { type: "application/zip" });
    filename = name + ".zip";
  }
  try {
    await dl.save({ filename, data });
    if (filename !== name) toast(`Als „${filename}“ gespeichert (ZIP-Hülle; kann direkt wieder importiert werden).`, "info");
  } catch (e) {
    const code = (e as { code?: string })?.code;
    if (code === "declined") return;
    toast(code === "rate_limited" ? "Bitte kurz warten und erneut versuchen." : `Speichern nicht möglich (${code ?? "unbekannt"}).`, "warning");
  }
}

/** Liest eine importierte Datei; ZIP-Hüllen (aus dem Artefakt-Export) werden automatisch entpackt. */
export async function readImportBytes(file: Blob): Promise<Uint8Array> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const { unzipSync } = await import("fflate");
    const entries = Object.values(unzipSync(bytes));
    if (entries[0]) return entries[0];
  }
  return bytes;
}

export function canShareFiles(): boolean {
  if (inArtifact()) return false; // Teilen-Menü ist im Artefakt gesperrt
  try {
    const f = new File(["x"], "x.txt", { type: "text/plain" });
    return typeof navigator !== "undefined" && !!navigator.canShare && navigator.canShare({ files: [f] });
  } catch {
    return false;
  }
}

/** Öffnet das System-Teilen-Menü. Gibt false zurück, wenn nicht unterstützt. */
export async function shareBlob(name: string, blob: Blob, title = name): Promise<boolean> {
  const file = new File([blob], name, { type: blob.type || "application/octet-stream" });
  if (!navigator.canShare?.({ files: [file] })) return false;
  try {
    await navigator.share({ files: [file], title });
    return true;
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") return true; // vom Benutzer abgebrochen
    throw e;
  }
}

export function isAppleDevice(): boolean {
  const ua = navigator.userAgent;
  return /iPad|iPhone|Macintosh/.test(ua) && ("ontouchend" in document || /iPhone|iPad/.test(ua) || /Safari/.test(ua));
}

export function readFileAsDataURL(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

export function pickFiles(accept: string, multiple = false): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = multiple;
    input.onchange = () => resolve(Array.from(input.files ?? []));
    input.click();
  });
}
