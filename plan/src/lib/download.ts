// Herunterladen und Teilen (Teilen-Menü: auf iPad u. a. AirDrop, Dateien-App, USB-Stick).
export function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function canShareFiles(): boolean {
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
