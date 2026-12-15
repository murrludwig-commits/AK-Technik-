"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { abortUpload, beginUpload, finishUpload } from "@/app/dateien/actions";
import { formatSize, MAX_FILE_BYTES, type UploadTarget } from "@/lib/files";
import { browserClient } from "@/lib/supabase/browser";

interface Row { name: string; size: number; status: "wartet" | "läuft" | "fertig" | "fehler"; message?: string }

/**
 * Hochladen in drei Schritten: Server legt die Version an (Rechte, Größe, Speichergrenze),
 * der Browser lädt direkt in den privaten Speicher, der Server prüft die echte Größe.
 */
export function FileUpload({ target, fileId, label = "Dateien hochladen", supabaseUrl, supabaseKey, multiple = true }: {
  target: UploadTarget; fileId?: string; label?: string; supabaseUrl: string; supabaseKey: string; multiple?: boolean;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();

  async function upload(files: File[]) {
    if (!files.length || busy) return;
    setBusy(true);
    const list: Row[] = files.map((f) => ({ name: f.name, size: f.size, status: "wartet" }));
    setRows(list);
    const set = (i: number, patch: Partial<Row>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
    const storage = browserClient(supabaseUrl, supabaseKey).storage.from("files");
    let any = false;
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (f.size > MAX_FILE_BYTES) { set(i, { status: "fehler", message: "größer als 10 MB" }); continue; }
      if (f.size === 0) { set(i, { status: "fehler", message: "leere Datei" }); continue; }
      set(i, { status: "läuft" });
      const b = await beginUpload({ fileId, name: f.name, mime: f.type || "application/octet-stream", size: f.size, target });
      if (!b.ok) { set(i, { status: "fehler", message: b.error }); continue; }
      const { error } = await storage.upload(b.path, f, { contentType: f.type || "application/octet-stream", upsert: false });
      if (error) { await abortUpload(b.versionId, b.path); set(i, { status: "fehler", message: error.message }); continue; }
      const fin = await finishUpload(b.versionId);
      if (!fin.ok) { set(i, { status: "fehler", message: fin.error }); continue; }
      set(i, { status: "fertig" });
      any = true;
    }
    setBusy(false);
    if (input.current) input.current.value = "";
    if (any) router.refresh();
  }

  return (
    <div
      className={`dropzone${drag ? " is-drag" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); void upload(Array.from(e.dataTransfer.files).slice(0, multiple ? 20 : 1)); }}
    >
      <input ref={input} type="file" multiple={multiple} hidden onChange={(e) => void upload(Array.from(e.target.files ?? []))} aria-label={label} />
      <button type="button" className="btn btn--primary" disabled={busy} onClick={() => input.current?.click()}>{busy ? "Wird hochgeladen …" : label}</button>
      <span className="muted" style={{ fontSize: 13 }}>oder hierher ziehen · höchstens 10 MB pro Datei</span>
      {rows.length > 0 && (
        <ul className="upload-list" aria-live="polite">
          {rows.map((r, i) => (
            <li key={i}>
              <span>{r.name} <span className="muted">({formatSize(r.size)})</span></span>
              <span className={`chip ${r.status === "fertig" ? "chip--ok" : r.status === "fehler" ? "chip--error" : "chip--info"}`}>
                {r.status === "fertig" ? "hochgeladen" : r.status === "fehler" ? `Fehler: ${r.message ?? ""}` : r.status}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
