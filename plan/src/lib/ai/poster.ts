// KI-Funktionen des Plakatdesigners. Ergebnisse werden geprüft und bereinigt, bevor sie ins Plakat kommen.
import { uid } from "../db";
import type { EventItem, Fill, Poster, PosterElement } from "../types";
import { PHASE_LABEL } from "../types";
import { FONT_FAMILIES, newElement } from "../poster";
import { dataUrlToAttachment, extractJson, runAI } from "./providers";

const ICON_NAMES =
  "music, music-2, guitar, mic, speaker, volume, radio, lightbulb, projector, tv, video, camera, theater, party, sparkles, star, heart, smile, trophy, gift, ticket, calendar, clock, map-pin, globe, mail, phone, info, users, coffee, food, car, wifi, zap, sun, accessibility";

function eventContext(ev?: EventItem): string {
  if (!ev) return "Keine Veranstaltung verknüpft.";
  return JSON.stringify(
    {
      name: ev.name,
      beschreibung: ev.description,
      datum: ev.date,
      enddatum: ev.endDate,
      beginn: ev.start,
      ende: ev.end,
      ort: ev.location,
      phase: PHASE_LABEL[ev.phase],
      verantwortlich: ev.responsible,
      technik: ev.equipment,
      zusatz: ev.customFields,
    },
    null,
    1,
  );
}

function schema(p: Poster): string {
  return `Das Plakat ist ${p.width.toFixed(0)} mm breit und ${p.height.toFixed(0)} mm hoch. Koordinaten in Millimetern, Ursprung oben links.
Antworte ausschließlich mit JSON in dieser Form:
{
  "background": {"type": "solid"|"linear"|"radial", "color": "#rrggbb", "color2": "#rrggbb", "angle": 0-360},
  "elements": [
    {"type":"text","name":"Titel","x":0,"y":0,"w":0,"h":0,"rotation":0,"text":"…","fontSize": Schriftgröße in pt,"fontWeight":400-900,"color":"#rrggbb","align":"left"|"center"|"right","fontFamily": eine von ${JSON.stringify(FONT_FAMILIES)}},
    {"type":"shape","shape":"rect"|"ellipse"|"triangle"|"diamond"|"star"|"line","x":0,"y":0,"w":0,"h":0,"fill":{"type":"solid"|"linear"|"radial","color":"#rrggbb","color2":"#rrggbb","angle":90},"radius":0,"opacity":1},
    {"type":"icon","icon": eines von [${ICON_NAMES}],"x":0,"y":0,"w":0,"h":0,"color":"#rrggbb"},
    {"type":"info","label":"Datum","text":"…","icon":"calendar","x":0,"y":0,"w":0,"h":0,"fill":{"type":"solid","color":"#rrggbb"},"color":"#rrggbb","fontSize":14,"radius":3},
    {"type":"qr","qrValue":"https://…","x":0,"y":0,"w":0,"h":0},
    {"type":"table","rows":[["Kopf","Kopf"],["Zelle","Zelle"]],"x":0,"y":0,"w":0,"h":0,"fontSize":12,"headerFill":"#rrggbb"}
  ],
  "notes": "kurze Begründung der Gestaltung auf Deutsch"
}
Regeln: Alle Elemente vollständig innerhalb des Plakats, Ränder mindestens 5 % der kürzeren Seite. Gut lesbare Kontraste, klare Hierarchie (Titel groß), maximal 12 Elemente. Erfinde keine Fakten: verwende nur Angaben aus der Veranstaltung oder dem Wunsch; fehlende Angaben als Platzhalter in eckigen Klammern, z. B. [Eintritt]. Texte auf Deutsch.`;
}

const HEX = /^#[0-9a-f]{3,8}$/i;
const num = (v: unknown, d: number, min = -1e6, max = 1e6) => (typeof v === "number" && isFinite(v) ? Math.min(max, Math.max(min, v)) : d);
const col = (v: unknown, d: string) => (typeof v === "string" && HEX.test(v) ? v : d);

function cleanFill(f: unknown, d: Fill): Fill {
  if (!f || typeof f !== "object") return d;
  const o = f as Record<string, unknown>;
  const type = o.type === "linear" || o.type === "radial" ? o.type : "solid";
  return { type, color: col(o.color, d.color), color2: col(o.color2, String(o.color ?? d.color)), angle: num(o.angle, 90, 0, 360) };
}

export function sanitizeDesign(raw: unknown, p: Poster, keep: PosterElement[] = []): Pick<Poster, "background" | "elements"> & { notes: string } {
  const o = (raw ?? {}) as Record<string, unknown>;
  const list = Array.isArray(o.elements) ? o.elements : [];
  const elements: PosterElement[] = [];
  const types = new Set(["text", "shape", "icon", "info", "qr", "table", "image"]);
  for (const r of list.slice(0, 30)) {
    if (!r || typeof r !== "object") continue;
    const e = r as Record<string, unknown>;
    const type = String(e.type);
    if (!types.has(type)) continue;
    // Bilder dürfen nur übernommen werden, wenn sie schon im Plakat existieren (KI kann keine Bilder erfinden)
    const existing = keep.find((k) => k.id === e.id);
    if (type === "image" && !existing) continue;
    const base = existing ?? newElement(type as PosterElement["type"], p);
    const el: PosterElement = {
      ...base,
      id: existing?.id ?? uid(),
      name: typeof e.name === "string" ? e.name.slice(0, 60) : base.name,
      x: num(e.x, base.x, -p.width, p.width * 2),
      y: num(e.y, base.y, -p.height, p.height * 2),
      w: num(e.w, base.w, 1, p.width * 2),
      h: num(e.h, base.h, 1, p.height * 2),
      rotation: num(e.rotation, 0, -360, 360),
      opacity: num(e.opacity, 1, 0, 1),
    };
    if (typeof e.text === "string") el.text = e.text.slice(0, 2000);
    if (typeof e.label === "string") el.label = e.label.slice(0, 60);
    if (e.fontSize !== undefined) el.fontSize = num(e.fontSize, base.fontSize ?? 24, 4, 600);
    if (e.fontWeight !== undefined) el.fontWeight = num(e.fontWeight, 400, 100, 900);
    if (typeof e.fontFamily === "string") el.fontFamily = FONT_FAMILIES.includes(e.fontFamily) ? e.fontFamily : base.fontFamily;
    if (e.color !== undefined) el.color = col(e.color, base.color ?? "#000000");
    if (e.align === "left" || e.align === "center" || e.align === "right") el.align = e.align;
    if (typeof e.shape === "string" && ["rect", "ellipse", "triangle", "diamond", "star", "line"].includes(e.shape)) el.shape = e.shape as PosterElement["shape"];
    if (e.fill) el.fill = cleanFill(e.fill, base.fill ?? { type: "solid", color: "#7c3aed" });
    if (e.radius !== undefined) el.radius = num(e.radius, 0, 0, 500);
    if (typeof e.icon === "string") el.icon = ICON_NAMES.includes(e.icon) ? e.icon : "star";
    if (typeof e.qrValue === "string") el.qrValue = e.qrValue.slice(0, 500);
    if (Array.isArray(e.rows)) el.rows = (e.rows as unknown[]).slice(0, 20).map((row) => (Array.isArray(row) ? row.slice(0, 8).map((c) => String(c ?? "")) : []));
    if (e.headerFill !== undefined) el.headerFill = col(e.headerFill, "#222e76");
    elements.push(el);
  }
  if (elements.length === 0) throw new Error("Die KI hat keine verwendbaren Gestaltungselemente geliefert.");
  return { background: { ...cleanFill(o.background, p.background), image: p.background.image }, elements, notes: typeof o.notes === "string" ? o.notes : "" };
}

const SYSTEM = "Du bist eine erfahrene Grafikdesignerin für Veranstaltungsplakate. Du gestaltest klar, modern und gut lesbar auf Deutsch.";

export async function aiDesignPoster(p: Poster, ev: EventItem | undefined, wish: string) {
  const text = await runAI("poster", {
    system: SYSTEM,
    json: true,
    messages: [
      {
        role: "user",
        content: `Erstelle einen vollständigen Plakatentwurf.\n\nVeranstaltung:\n${eventContext(ev)}\n\nWunsch des Benutzers: ${wish || "kein besonderer Wunsch"}\n\n${schema(p)}`,
      },
    ],
  });
  return sanitizeDesign(extractJson(text), p, p.elements.filter((e) => e.type === "image"));
}

export async function aiImprovePoster(p: Poster, previewPng: string | null, ev: EventItem | undefined, wish: string) {
  const current = {
    background: p.background.image ? { ...p.background, image: "[Hintergrundbild]" } : p.background,
    elements: p.elements.map((e) => (e.src ? { ...e, src: "[Bild – Position/Größe änderbar, Inhalt nicht]" } : e)),
  };
  const text = await runAI("poster", {
    system: SYSTEM,
    json: true,
    messages: [
      {
        role: "user",
        content: `Verbessere dieses bestehende Plakat (Lesbarkeit, Hierarchie, Abstände, Farben, Ausrichtung). Behalte vorhandene Elemente mit ihrer "id" bei, wenn sie sinnvoll sind; Bilder (type image) nur verschieben/skalieren.\n\nAktuelles Plakat:\n${JSON.stringify(current)}\n\nVeranstaltung:\n${eventContext(ev)}\n\nWunsch: ${wish || "allgemein verbessern"}\n\n${schema(p)}\nBilder im Format {"type":"image","id":"…","x":…,"y":…,"w":…,"h":…}.`,
        attachments: previewPng ? [dataUrlToAttachment(previewPng, "plakat.png")] : undefined,
      },
    ],
  });
  return sanitizeDesign(extractJson(text), p, p.elements);
}

export async function aiSuggestTexts(ev: EventItem | undefined, wish: string): Promise<string> {
  return runAI("poster", {
    system: SYSTEM,
    messages: [
      {
        role: "user",
        content: `Formuliere für ein Veranstaltungsplakat: 5 Titelvorschläge, 3 kurze Untertitel/Slogans und einen Beschreibungstext (max. 40 Wörter). Erfinde keine Fakten.\n\nVeranstaltung:\n${eventContext(ev)}\n\nWunsch: ${wish || "–"}`,
      },
    ],
  });
}

export async function aiSuggestColors(p: Poster, wish: string): Promise<{ name: string; colors: string[] }[]> {
  const text = await runAI("poster", {
    system: SYSTEM,
    json: true,
    messages: [
      {
        role: "user",
        content: `Schlage 4 Farbpaletten für ein Plakat vor (je 5 Farben: Hintergrund, Hintergrund 2, Akzent, Text hell, Text dunkel). Thema/Wunsch: ${wish || p.name}. Antworte nur als JSON: {"palettes":[{"name":"…","colors":["#…","#…","#…","#…","#…"]}]}`,
      },
    ],
  });
  const o = extractJson<{ palettes?: { name?: string; colors?: string[] }[] }>(text);
  return (o.palettes ?? [])
    .map((x) => ({ name: String(x.name ?? "Palette"), colors: (x.colors ?? []).filter((c) => HEX.test(c)).slice(0, 5) }))
    .filter((x) => x.colors.length >= 3);
}

export async function aiAnalyzeImage(dataUrl: string, question: string): Promise<string> {
  return runAI("poster", {
    system: SYSTEM,
    messages: [
      {
        role: "user",
        content: question || "Analysiere dieses Bild für die Verwendung auf einem Veranstaltungsplakat: Motiv, Stimmung, dominante Farben (als Hex), Bildqualität und Vorschläge, wie es eingesetzt werden kann.",
        attachments: [dataUrlToAttachment(dataUrl, "bild")],
      },
    ],
  });
}
