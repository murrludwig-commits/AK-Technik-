"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { browserClient } from "@/lib/supabase/browser";
import { galleryAbort, galleryBegin, galleryFinish } from "./actions";

interface Row { name: string; status: "wartet" | "läuft" | "fertig" | "fehler"; message?: string }
const MAX_SIDE = 2048;
const THUMB_SIDE = 480;

/** Bild verkleinern und als JPEG neu speichern – dabei fallen Metadaten wie GPS-Ort weg. */
async function shrink(file: File, max: number, quality: number): Promise<{ blob: Blob; width: number; height: number }> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const width = Math.max(1, Math.round(bmp.width * scale)), height = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, width, height);
  g.drawImage(bmp, 0, 0, width, height);
  bmp.close();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", quality));
  if (!blob) throw new Error("Bild konnte nicht umgewandelt werden");
  return { blob, width, height };
}

export function PhotoUpload({ supabaseUrl, supabaseKey, orders }: {
  supabaseUrl: string; supabaseKey: string; orders: { id: string; label: string }[];
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [caption, setCaption] = useState("");
  const [orderId, setOrderId] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();

  async function upload(files: File[]) {
    const images = files.filter((f) => f.type.startsWith("image/")).slice(0, 30);
    if (!images.length || busy) return;
    setBusy(true);
    setRows(images.map((f) => ({ name: f.name, status: "wartet" })));
    const set = (i: number, patch: Partial<Row>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
    const storage = browserClient(supabaseUrl, supabaseKey).storage.from("gallery");
    let any = false;
    for (let i = 0; i < images.length; i++) {
      set(i, { status: "läuft" });
      let id = "";
      try {
        if (images[i].size > 40 * 1024 * 1024) throw new Error("größer als 40 MB");
        const full = await shrink(images[i], MAX_SIDE, 0.85);
        const thumb = await shrink(images[i], THUMB_SIDE, 0.78);
        const b = await galleryBegin({ caption, orderId: orderId || undefined, width: full.width, height: full.height });
        if (!b.ok) throw new Error(b.error);
        id = b.id;
        const up1 = await storage.upload(b.path, full.blob, { contentType: "image/jpeg", upsert: false });
        if (up1.error) throw new Error(up1.error.message);
        const up2 = await storage.upload(b.thumbPath, thumb.blob, { contentType: "image/jpeg", upsert: false });
        if (up2.error) throw new Error(up2.error.message);
        const fin = await galleryFinish(b.id);
        if (!fin.ok) throw new Error(fin.error);
        set(i, { status: "fertig" });
        any = true;
      } catch (e) {
        if (id) await galleryAbort(id);
        set(i, { status: "fehler", message: e instanceof Error ? e.message : String(e) });
      }
    }
    setBusy(false);
    if (input.current) input.current.value = "";
    if (any) router.refresh();
  }

  return (
    <section className="card" aria-labelledby="h-upload">
      <h2 id="h-upload" className="card__title">Fotos hochladen</h2>
      <div className="form__row">
        <div className="field">
          <label htmlFor="g-caption">Bildunterschrift (für alle Fotos dieses Uploads)</label>
          <input id="g-caption" value={caption} maxLength={200} onChange={(e) => setCaption(e.target.value)} placeholder="z. B. Lichtaufbau Weihnachtskonzert" />
        </div>
        {orders.length > 0 && (
          <div className="field">
            <label htmlFor="g-order">Auftrag (optional)</label>
            <select id="g-order" value={orderId} onChange={(e) => setOrderId(e.target.value)}>
              <option value="">– kein Auftrag –</option>
              {orders.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </div>
        )}
      </div>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => void upload(Array.from(e.target.files ?? []))} aria-label="Fotos auswählen" />
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <button type="button" className="btn btn--primary" disabled={busy} onClick={() => input.current?.click()}>{busy ? "Wird hochgeladen …" : "Fotos auswählen"}</button>
        <span className="muted" style={{ fontSize: 12 }}>Bis zu 30 Fotos auf einmal. Sie werden verkleinert, Standort- und Kameradaten werden entfernt.</span>
      </div>
      {rows.length > 0 && (
        <ul className="upload-list" aria-live="polite">
          {rows.map((r, i) => (
            <li key={i}>
              <span>{r.name}</span>
              <span className={`chip ${r.status === "fertig" ? "chip--ok" : r.status === "fehler" ? "chip--error" : "chip--info"}`}>
                {r.status === "fertig" ? "hochgeladen" : r.status === "fehler" ? `Fehler: ${r.message ?? ""}` : r.status}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
