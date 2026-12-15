"use client";

import { useState } from "react";
import QRCode from "qrcode";
import { textOn } from "@/lib/badge";
import { readableMask } from "@/lib/qr-mask";

export interface BadgeImageData {
  fileName: string;
  title: string;
  subtitle: string;
  logoUrl: string | null;
  color: string;
  kindLabel: string;
  name: string;
  subline: string;
  lines: string[];
  photoUrl: string | null;
  qrText: string;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/** Zeichnet die Karte in Druckqualität (Scheckkarte, 300 dpi) und lädt sie als PNG herunter. */
export function BadgeImageButton({ data }: { data: BadgeImageData }) {
  const [state, setState] = useState<"" | "busy" | "nofoto" | "fehler">("");

  async function render() {
    setState("busy");
    try {
      const W = 1012, H = 638; // 85,6 × 54 mm bei 300 dpi
      const canvas = document.createElement("canvas");
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext("2d")!;
      const on = textOn(data.color);
      ctx.fillStyle = "#0b1530";
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = data.color;
      ctx.fillRect(0, 0, W, 120);
      let x = 40;
      if (data.logoUrl) {
        try {
          const logo = await loadImage(data.logoUrl);
          const h = 80, w = Math.min(200, (logo.width / logo.height) * h);
          ctx.drawImage(logo, x, 20, w, h);
          x += w + 20;
        } catch { /* Logo optional */ }
      }
      ctx.fillStyle = on;
      ctx.font = "bold 44px sans-serif";
      ctx.fillText(data.title, x, data.subtitle ? 62 : 76);
      if (data.subtitle) { ctx.font = "26px sans-serif"; ctx.fillText(data.subtitle, x, 98); }
      ctx.font = "bold 28px sans-serif";
      ctx.textAlign = "right";
      ctx.fillText(data.kindLabel, W - 40, 72);
      ctx.textAlign = "left";

      let photoOk = true;
      if (data.photoUrl) {
        try {
          const img = await loadImage(data.photoUrl);
          const pw = 250, ph = 320, s = Math.max(pw / img.width, ph / img.height);
          const sw = pw / s, sh = ph / s;
          ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 40, 160, pw, ph);
        } catch { photoOk = false; }
      }
      if (!data.photoUrl || !photoOk) {
        ctx.fillStyle = "#1b2a52";
        ctx.fillRect(40, 160, 250, 320);
      }
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 46px sans-serif";
      ctx.fillText(data.name.slice(0, 26), 320, 210);
      ctx.fillStyle = "#b9c6e4";
      ctx.font = "30px sans-serif";
      if (data.subline) ctx.fillText(data.subline.slice(0, 34), 320, 258);
      ctx.font = "28px sans-serif";
      data.lines.forEach((l, i) => ctx.fillText(l, 320, 320 + i * 42));

      const qr = await loadImage(await QRCode.toDataURL(data.qrText, { margin: 2, width: 260, errorCorrectionLevel: "M", maskPattern: readableMask(data.qrText, "M") }));
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(W - 300, H - 300, 270, 270);
      ctx.drawImage(qr, W - 295, H - 295, 260, 260);

      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
      if (!blob) throw new Error("kein Bild");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = data.fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setState(data.photoUrl && !photoOk ? "nofoto" : "");
    } catch {
      setState("fehler");
    }
  }

  return (
    <span className="no-print" style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
      <button type="button" className="btn" onClick={render} disabled={state === "busy"}>{state === "busy" ? "Bild wird erstellt …" : "Als Bild speichern"}</button>
      {state === "nofoto" && <span role="status" className="muted" style={{ fontSize: 12 }}>Gespeichert, aber ohne Foto (Foto nicht ladbar).</span>}
      {state === "fehler" && <span role="alert" className="muted" style={{ fontSize: 12 }}>Bild konnte nicht erstellt werden.</span>}
    </span>
  );
}
