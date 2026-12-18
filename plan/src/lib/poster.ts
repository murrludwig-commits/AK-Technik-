// Plakatdesigner: Formate, Element-Vorlagen, Speichern, Export (SVG, PNG, JPG, PDF).
import { db, nowIso, uid } from "./db";
import { logHistory } from "./history";
import type { EventItem, Poster, PosterElement, PosterFormat } from "./types";
import { formatDate } from "./dates";

export const PT_TO_MM = 0.3528;
const PX_TO_MM = 25.4 / 96;

export const FORMATS: PosterFormat[] = [
  { id: "A0", label: "DIN A0 (841 × 1189 mm)", w: 841, h: 1189 },
  { id: "A1", label: "DIN A1 (594 × 841 mm)", w: 594, h: 841 },
  { id: "A2", label: "DIN A2 (420 × 594 mm)", w: 420, h: 594 },
  { id: "A3", label: "DIN A3 (297 × 420 mm)", w: 297, h: 420 },
  { id: "A4", label: "DIN A4 (210 × 297 mm)", w: 210, h: 297 },
  { id: "A5", label: "DIN A5 (148 × 210 mm)", w: 148, h: 210 },
  { id: "A6", label: "DIN A6 (105 × 148 mm)", w: 105, h: 148 },
  { id: "SQ30", label: "Quadratisch 30 × 30 cm", w: 300, h: 300 },
  { id: "SQ50", label: "Quadratisch 50 × 50 cm", w: 500, h: 500 },
  { id: "SQ70", label: "Quadratisch 70 × 70 cm", w: 700, h: 700 },
  { id: "FHD", label: "Bildschirm Full HD 1920 × 1080 px", w: 1920 * PX_TO_MM, h: 1080 * PX_TO_MM, digital: true },
  { id: "4K", label: "Bildschirm 4K 3840 × 2160 px", w: 3840 * PX_TO_MM, h: 2160 * PX_TO_MM, digital: true },
  { id: "IGP", label: "Social Media Beitrag 1080 × 1080 px", w: 1080 * PX_TO_MM, h: 1080 * PX_TO_MM, digital: true },
  { id: "IGS", label: "Story / Hochkant-Display 1080 × 1920 px", w: 1080 * PX_TO_MM, h: 1920 * PX_TO_MM, digital: true },
  { id: "custom", label: "Eigene Maße", w: 210, h: 297 },
];

export function formatById(id: string) {
  return FORMATS.find((f) => f.id === id);
}

export function isDigital(p: Poster) {
  return !!formatById(p.formatId)?.digital;
}

export function pxSize(p: Poster): { w: number; h: number } {
  return { w: Math.round(p.width / PX_TO_MM), h: Math.round(p.height / PX_TO_MM) };
}

export const FONT_FAMILIES = [
  "Inter, Segoe UI, Arial, sans-serif",
  "Georgia, 'Times New Roman', serif",
  "'Arial Black', 'Segoe UI Black', Impact, sans-serif",
  "'Courier New', monospace",
  "'Trebuchet MS', Verdana, sans-serif",
  "Impact, 'Arial Narrow', sans-serif",
];

export function newElement(type: PosterElement["type"], p: Pick<Poster, "width" | "height">, patch: Partial<PosterElement> = {}): PosterElement {
  const s = Math.min(p.width, p.height);
  const base: PosterElement = {
    id: uid(),
    type,
    name: { text: "Text", image: "Bild", shape: "Form", icon: "Icon", qr: "QR-Code", table: "Tabelle", info: "Infofeld" }[type],
    x: p.width * 0.1,
    y: p.height * 0.1,
    w: s * 0.5,
    h: s * 0.15,
    rotation: 0,
    opacity: 1,
  };
  const defaults: Record<PosterElement["type"], Partial<PosterElement>> = {
    text: { text: "Neuer Text", fontFamily: FONT_FAMILIES[0], fontSize: Math.round(s / 6), fontWeight: 700, align: "left", color: "#0f163b", lineHeight: 1.15 },
    image: { w: s * 0.5, h: s * 0.35, fit: "cover", radius: 0 },
    shape: { shape: "rect", w: s * 0.3, h: s * 0.2, fill: { type: "solid", color: "#7c3aed" }, stroke: "#000000", strokeWidth: 0, radius: 0 },
    icon: { icon: "music", w: s * 0.12, h: s * 0.12, color: "#7c3aed", strokeWidth: 2 },
    qr: { qrValue: "https://", w: s * 0.2, h: s * 0.2, color: "#0f163b", fill: { type: "solid", color: "#ffffff" } },
    table: {
      w: s * 0.7,
      h: s * 0.25,
      rows: [
        ["Uhrzeit", "Programm"],
        ["18:00", "Einlass"],
        ["19:00", "Beginn"],
      ],
      headerFill: "#222e76",
      color: "#0f163b",
      fontFamily: FONT_FAMILIES[0],
      fontSize: Math.round(s / 30),
      stroke: "#cbd5e1",
    },
    info: { label: "Datum", text: "Sa, 01.01.2027", w: s * 0.4, h: s * 0.1, fill: { type: "solid", color: "#eef2ff" }, color: "#0f163b", fontFamily: FONT_FAMILIES[0], fontSize: Math.round(s / 22), radius: 3, icon: "calendar" },
  };
  const el = { ...base, ...defaults[type], ...patch };
  // Infofelder: Schriftgröße passend zur Feldhöhe, falls nicht ausdrücklich angegeben
  if (type === "info" && patch.fontSize === undefined) el.fontSize = Math.max(6, Math.round((el.h * 0.34) / PT_TO_MM));
  return el;
}

export function blankPoster(patch: Partial<Poster> = {}): Poster {
  const now = nowIso();
  return {
    id: uid(),
    name: "Neues Plakat",
    formatId: "A3",
    width: 297,
    height: 420,
    background: { type: "linear", color: "#ffffff", color2: "#eef2ff", angle: 160 },
    elements: [],
    guides: [],
    bleed: 3,
    favorite: false,
    createdAt: now,
    updatedAt: now,
    ...patch,
  };
}

export async function createPoster(patch: Partial<Poster> = {}): Promise<Poster> {
  const p = blankPoster(patch);
  await db.posters.add(p);
  await logHistory({ entity: "poster", entityId: p.id, action: "create", label: `Plakat erstellt: ${p.name}`, source: "user", after: { ...p, elements: undefined } });
  return p;
}

export async function savePoster(p: Poster, source: "user" | "ai" = "user", label?: string) {
  const before = await db.posters.get(p.id);
  const after = { ...p, updatedAt: nowIso() };
  await db.posters.put(after);
  if (label) await logHistory({ entity: "poster", entityId: p.id, action: "update", label, source, before, after });
}

// ---------- Vorlagen ohne KI (offline) ----------

export function templateFromEvent(kind: "klassisch" | "modern" | "minimal", p: Poster, ev?: EventItem): Pick<Poster, "background" | "elements"> {
  const W = p.width;
  const H = p.height;
  const s = Math.min(W, H);
  const title = ev?.name ?? "Veranstaltungstitel";
  const date = ev ? `${formatDate(ev.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}` : "Datum";
  const time = ev ? `${ev.start} – ${ev.end} Uhr` : "Uhrzeit";
  const place = ev?.location || "Veranstaltungsort";
  const desc = ev?.description?.slice(0, 220) || "Kurze Beschreibung der Veranstaltung.";
  const T = (patch: Partial<PosterElement>) => newElement("text", p, patch);
  if (kind === "modern") {
    return {
      background: { type: "linear", color: "#0f163b", color2: "#6d28d9", angle: 145 },
      elements: [
        newElement("shape", p, { name: "Akzentkreis", shape: "ellipse", x: W * 0.45, y: -H * 0.08, w: W * 0.75, h: W * 0.75, fill: { type: "radial", color: "#a78bfa", color2: "#7c3aed00" }, opacity: 0.6 }),
        T({ name: "Titel", text: title.toUpperCase(), x: W * 0.08, y: H * 0.34, w: W * 0.84, h: H * 0.22, fontSize: Math.round(s / 5.5), color: "#ffffff", fontWeight: 800, fontFamily: FONT_FAMILIES[2] }),
        newElement("shape", p, { name: "Linie", shape: "rect", x: W * 0.08, y: H * 0.58, w: W * 0.2, h: s * 0.012, fill: { type: "solid", color: "#c4b5fd" } }),
        newElement("info", p, { name: "Datum", label: "Datum", text: date, icon: "calendar", x: W * 0.08, y: H * 0.62, w: W * 0.84, h: H * 0.07, fill: { type: "solid", color: "#ffffff1a" }, color: "#ffffff" }),
        newElement("info", p, { name: "Uhrzeit", label: "Uhrzeit", text: time, icon: "clock", x: W * 0.08, y: H * 0.705, w: W * 0.84, h: H * 0.07, fill: { type: "solid", color: "#ffffff1a" }, color: "#ffffff" }),
        newElement("info", p, { name: "Ort", label: "Ort", text: place, icon: "map-pin", x: W * 0.08, y: H * 0.79, w: W * 0.84, h: H * 0.07, fill: { type: "solid", color: "#ffffff1a" }, color: "#ffffff" }),
        T({ name: "Beschreibung", text: desc, x: W * 0.08, y: H * 0.88, w: W * 0.84, h: H * 0.08, fontSize: Math.round(s / 22), fontWeight: 400, color: "#e0e7ff" }),
      ],
    };
  }
  if (kind === "minimal") {
    return {
      background: { type: "solid", color: "#f8fafc" },
      elements: [
        T({ name: "Datum groß", text: ev ? formatDate(ev.date, { day: "2-digit", month: "2-digit" }) : "01.01", x: W * 0.08, y: H * 0.08, w: W * 0.84, h: H * 0.2, fontSize: Math.round(s / 4), color: "#7c3aed", fontWeight: 800 }),
        T({ name: "Titel", text: title, x: W * 0.08, y: H * 0.32, w: W * 0.84, h: H * 0.25, fontSize: Math.round(s / 7), color: "#0f163b", fontWeight: 700 }),
        T({ name: "Details", text: `${time}\n${place}`, x: W * 0.08, y: H * 0.62, w: W * 0.84, h: H * 0.12, fontSize: Math.round(s / 22), color: "#334155", fontWeight: 500 }),
        T({ name: "Beschreibung", text: desc, x: W * 0.08, y: H * 0.78, w: W * 0.6, h: H * 0.15, fontSize: Math.round(s / 24), color: "#475569", fontWeight: 400 }),
        newElement("shape", p, { name: "Balken", shape: "rect", x: 0, y: H * 0.97, w: W, h: H * 0.03, fill: { type: "linear", color: "#222e76", color2: "#7c3aed", angle: 90 } }),
      ],
    };
  }
  return {
    background: { type: "solid", color: "#ffffff" },
    elements: [
      newElement("shape", p, { name: "Kopfbereich", shape: "rect", x: 0, y: 0, w: W, h: H * 0.42, fill: { type: "linear", color: "#172055", color2: "#5b21b6", angle: 135 } }),
      newElement("icon", p, { name: "Symbol", icon: "music", x: W * 0.08, y: H * 0.06, w: s * 0.12, h: s * 0.12, color: "#c4b5fd" }),
      T({ name: "Titel", text: title, x: W * 0.08, y: H * 0.2, w: W * 0.84, h: H * 0.18, fontSize: Math.round(s / 7), color: "#ffffff", fontWeight: 800 }),
      newElement("info", p, { name: "Datum", label: "Datum", text: date, icon: "calendar", x: W * 0.08, y: H * 0.47, w: W * 0.84, h: H * 0.08 }),
      newElement("info", p, { name: "Uhrzeit", label: "Uhrzeit", text: time, icon: "clock", x: W * 0.08, y: H * 0.57, w: W * 0.84, h: H * 0.08 }),
      newElement("info", p, { name: "Ort", label: "Ort", text: place, icon: "map-pin", x: W * 0.08, y: H * 0.67, w: W * 0.84, h: H * 0.08 }),
      T({ name: "Beschreibung", text: desc, x: W * 0.08, y: H * 0.79, w: W * 0.6, h: H * 0.16, fontSize: Math.round(s / 22), color: "#334155", fontWeight: 400 }),
      newElement("qr", p, { name: "QR-Code", qrValue: "https://", x: W * 0.74, y: H * 0.8, w: s * 0.18, h: s * 0.18 }),
    ],
  };
}

// ---------- Export ----------

export async function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Bild konnte nicht gerendert werden."));
    img.src = src;
  });
}

/** Größte sichere Canvas-Größe (iPad/Safari begrenzt auf ca. 16,7 Mio. Pixel). */
const MAX_PIXELS = 16_000_000;

export function exportPixelSize(p: Poster, dpi: number, withBleed: boolean): { w: number; h: number; dpi: number; capped: boolean } {
  const wMm = p.width + (withBleed ? 2 * p.bleed : 0);
  const hMm = p.height + (withBleed ? 2 * p.bleed : 0);
  let w = Math.round((wMm / 25.4) * dpi);
  let h = Math.round((hMm / 25.4) * dpi);
  let capped = false;
  if (w * h > MAX_PIXELS) {
    const f = Math.sqrt(MAX_PIXELS / (w * h));
    w = Math.floor(w * f);
    h = Math.floor(h * f);
    dpi = Math.floor(dpi * f);
    capped = true;
  }
  return { w, h, dpi, capped };
}

export async function svgToCanvas(svg: string, w: number, h: number, background?: string): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const img = await loadImage(url);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Zeichenfläche nicht verfügbar (zu groß für dieses Gerät?).");
    if (background) {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.drawImage(img, 0, 0, w, h);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function canvasToBlob(c: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("Export fehlgeschlagen."))), type, quality));
}

/** Schriftdateien als @font-face (eingebettet), damit Export und SVG ohne Installation gleich aussehen. */
export async function customFontsCss(): Promise<string> {
  const fonts = await db.fonts.toArray();
  const parts: string[] = [];
  for (const f of fonts) {
    const buf = new Uint8Array(await f.data.arrayBuffer());
    let s = "";
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    parts.push(`@font-face{font-family:"${f.family}";src:url(data:${f.data.type || "font/ttf"};base64,${btoa(s)});}`);
  }
  return parts.join("\n");
}

export async function registerCustomFonts(): Promise<string[]> {
  const fonts = await db.fonts.toArray();
  for (const f of fonts) {
    try {
      const face = new FontFace(f.family, await f.data.arrayBuffer());
      await face.load();
      document.fonts.add(face);
    } catch {
      /* fehlerhafte Schrift ignorieren */
    }
  }
  return fonts.map((f) => f.family);
}

export async function pdfFromCanvas(canvas: HTMLCanvasElement, wMm: number, hMm: number, cropMarks?: { bleed: number }): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const extra = cropMarks ? 10 : 0; // Platz für Schnittmarken
  const pw = wMm + 2 * extra;
  const ph = hMm + 2 * extra;
  const doc = new jsPDF({ orientation: pw > ph ? "landscape" : "portrait", unit: "mm", format: [pw, ph], compress: true });
  doc.addImage(canvas.toDataURL("image/jpeg", 0.95), "JPEG", extra, extra, wMm, hMm, undefined, "FAST");
  if (cropMarks) {
    const b = cropMarks.bleed;
    const x0 = extra + b;
    const y0 = extra + b;
    const x1 = extra + wMm - b;
    const y1 = extra + hMm - b;
    doc.setLineWidth(0.15);
    doc.setDrawColor(0);
    const L = 6;
    for (const [x, y] of [
      [x0, y0],
      [x1, y0],
      [x0, y1],
      [x1, y1],
    ]) {
      const dx = x === x0 ? -1 : 1;
      const dy = y === y0 ? -1 : 1;
      doc.line(x + dx * (b + 1), y, x + dx * (b + 1 + L), y);
      doc.line(x, y + dy * (b + 1), x, y + dy * (b + 1 + L));
    }
  }
  return doc.output("blob");
}
