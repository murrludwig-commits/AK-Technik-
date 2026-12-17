"use client";

import { useState } from "react";
import type { MonthExport } from "@/lib/calendar-export";

const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

/** Zeichnet die Monatsansicht auf eine Leinwand und lädt sie als PNG herunter (alles im Browser). */
export function MonthImage({ data }: { data: MonthExport }) {
  const [busy, setBusy] = useState(false);

  function draw(): HTMLCanvasElement {
    const W = 1600, pad = 40, head = 120, dayHead = 44;
    const rows = data.weeks.length;
    const cellW = (W - pad * 2) / 7, cellH = 170;
    const H = head + dayHead + rows * cellH + pad + 30;
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = c.getContext("2d")!;
    g.fillStyle = "#070d1f"; g.fillRect(0, 0, W, H);
    g.fillStyle = "#22d3ee"; g.font = "600 22px system-ui, sans-serif"; g.fillText("AK TECHNIK", pad, 52);
    g.fillStyle = "#ffffff"; g.font = "700 44px system-ui, sans-serif"; g.fillText(data.title, pad, 100);
    // Legende
    let lx = W - pad; g.font = "16px system-ui, sans-serif";
    for (const cal of [...data.calendars].reverse()) {
      const w = g.measureText(cal.name).width; lx -= w;
      g.fillStyle = "#c7d2e8"; g.fillText(cal.name, lx, 100);
      lx -= 22; g.fillStyle = cal.color; g.beginPath(); g.arc(lx + 8, 94, 7, 0, Math.PI * 2); g.fill(); lx -= 24;
    }
    g.font = "600 18px system-ui, sans-serif";
    WEEKDAYS.forEach((w, i) => { g.fillStyle = "#8fa2c4"; g.fillText(w, pad + i * cellW + 12, head + 28); });
    data.weeks.forEach((week, r) => week.forEach((d, i) => {
      const x = pad + i * cellW, y = head + dayHead + r * cellH;
      g.fillStyle = d.inMonth ? "#0d1a3a" : "#0a1330"; g.fillRect(x + 3, y + 3, cellW - 6, cellH - 6);
      g.fillStyle = d.inMonth ? "#ffffff" : "#4b5a7c"; g.font = "700 22px system-ui, sans-serif";
      g.fillText(String(Number(d.day.slice(8))), x + 14, y + 32);
      g.font = "15px system-ui, sans-serif";
      const max = 5;
      d.events.slice(0, max).forEach((e, k) => {
        const ey = y + 48 + k * 22;
        g.fillStyle = e.color; g.fillRect(x + 12, ey, 4, 16);
        g.fillStyle = e.cancelled ? "#6b7a99" : "#e6ecf8";
        let text = `${e.time ? `${e.time} ` : ""}${e.title}`;
        while (g.measureText(text).width > cellW - 40 && text.length > 3) text = text.slice(0, -2);
        if (text !== `${e.time ? `${e.time} ` : ""}${e.title}`) text += "…";
        g.fillText(text, x + 22, ey + 13);
      });
      if (d.events.length > max) { g.fillStyle = "#8fa2c4"; g.fillText(`+${d.events.length - max} weitere`, x + 22, y + 48 + max * 22 + 13); }
    }));
    g.fillStyle = "#4b5a7c"; g.font = "14px system-ui, sans-serif";
    g.fillText(`Stand: ${new Date().toLocaleString("de-DE")}`, pad, H - 18);
    return c;
  }

  function download() {
    setBusy(true);
    try {
      draw().toBlob((blob) => {
        if (!blob) return;
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `ak-technik-kalender-${data.month}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        setBusy(false);
      }, "image/png");
    } catch {
      setBusy(false);
    }
  }

  return <button type="button" className="btn btn--primary" onClick={download} disabled={busy}>{busy ? "…" : "Bild (PNG)"}</button>;
}
