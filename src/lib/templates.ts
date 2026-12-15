/** Vorlagen (Konzept §9): Arten, Inhalt, Formular-Auswertung und Export. */

export type TemplateKind = "auftrag" | "checkliste" | "nachricht" | "dokument";
export const TEMPLATE_KINDS: { key: TemplateKind; label: string; hint: string }[] = [
  { key: "auftrag", label: "Auftrag", hint: "Daraus wird mit einem Datum ein fertiger Auftrag – mit Checkliste und Geräten." },
  { key: "checkliste", label: "Checkliste", hint: "Die Punkte lassen sich in jeden Auftrag übernehmen." },
  { key: "nachricht", label: "Nachricht", hint: "Fertiger Text, der in einen Chat gesendet werden kann." },
  { key: "dokument", label: "Dokument", hint: "Text mit Checkliste, z. B. Protokoll oder Formular – zum Drucken oder als Word-Datei." },
];
export const isTemplateKind = (v: string): v is TemplateKind => TEMPLATE_KINDS.some((k) => k.key === v);
export const kindLabel = (k: string) => TEMPLATE_KINDS.find((x) => x.key === k)?.label ?? k;
/** Verwendung nur zeigen, wenn sie nicht schon im Namen der Art steckt („Checkliste“/„Checkliste“). */
export const showKind = (typeLabel: string, kind: string) => !typeLabel.toLowerCase().startsWith(kindLabel(kind).toLowerCase());

export const TEMPLATE_STATUS: Record<string, { label: string; tone: string }> = {
  wartet: { label: "Wartet auf Freigabe", tone: "warn" },
  freigegeben: { label: "Freigegeben", tone: "ok" },
  abgelehnt: { label: "Abgelehnt", tone: "error" },
};
export const SCOPE_LABEL: Record<string, string> = { gemeinsam: "Gemeinsam", privat: "Privat" };

export interface TemplateItem { item_id: string; qty: number }
export interface TemplateContent {
  checklist: string[];
  body: string;
  // nur bei Auftragsvorlagen
  items?: TemplateItem[];
  type_id?: string | null;
  priority?: string;
  location?: string;
  client?: string;
  requirements?: string;
  setup_plan?: string;
  start_time?: string | null;
  duration_min?: number;
  setup_min?: number;
  teardown_min?: number;
}

/** Wie viele leere Geräte-Zeilen das Formular zusätzlich anbietet. */
export const EXTRA_ITEM_ROWS = 3;
export const MAX_CHECKLIST = 100;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Eine Zeile = ein Checklistenpunkt; leere Zeilen und Aufzählungszeichen fallen weg. */
export function linesToChecklist(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)]|\[ ?\])\s*/, "").trim())
    .filter(Boolean)
    .map((l) => l.slice(0, 200))
    .slice(0, MAX_CHECKLIST);
}

function int(v: string, min: number, max: number, fallback: number): number {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

/**
 * Formularfelder → Inhalt. `get` liefert den getrimmten Feldwert ("" wenn leer).
 * Der Server bereinigt zusätzlich (template_clean_content); hier geht es um gute Fehlermeldungen.
 */
export function contentFromForm(kind: TemplateKind, get: (key: string) => string): { ok: true; content: TemplateContent } | { ok: false; error: string } {
  const content: TemplateContent = { checklist: linesToChecklist(get("checklist")), body: get("body").slice(0, 8000) };
  if (kind !== "auftrag") return { ok: true, content };

  const start = get("start_time");
  if (start && !TIME.test(start)) return { ok: false, error: "Die Uhrzeit bitte als HH:MM angeben." };
  const typeId = get("order_type_id");
  if (typeId && !UUID.test(typeId)) return { ok: false, error: "Ungültige Auftragsart." };
  const items: TemplateItem[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < 60; i++) {
    const id = get(`item_${i}`);
    if (!id) continue;
    if (!UUID.test(id)) return { ok: false, error: "Ungültiges Gerät." };
    if (seen.has(id)) continue;
    seen.add(id);
    items.push({ item_id: id, qty: int(get(`qty_${i}`), 1, 500, 1) });
  }
  return {
    ok: true,
    content: {
      ...content,
      items,
      type_id: typeId || null,
      priority: ["niedrig", "mittel", "hoch", "dringend"].includes(get("priority")) ? get("priority") : "mittel",
      location: get("location").slice(0, 120),
      client: get("client").slice(0, 120),
      requirements: get("requirements").slice(0, 4000),
      setup_plan: get("setup_plan").slice(0, 4000),
      start_time: start || null,
      duration_min: int(get("duration_min"), 15, 1440, 120),
      setup_min: int(get("setup_min"), 0, 720, 0),
      teardown_min: int(get("teardown_min"), 0, 720, 0),
    },
  };
}

export function formatMinutes(min: number | undefined): string {
  const m = Math.max(0, Math.round(min ?? 0));
  if (m < 60) return `${m} Min.`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} Std. ${r} Min.` : `${h} Std.`;
}

export interface ExportInput {
  title: string;
  typeLabel: string;
  description: string;
  kind: TemplateKind;
  content: TemplateContent;
  itemNames?: Record<string, string>;
  orderTypeName?: string | null;
}

/** Abschnitte für Export und Vorschau – eine Quelle für Text, Word und Druck. */
export function exportSections(t: ExportInput): { heading: string; lines: string[]; checklist?: boolean }[] {
  const c = t.content;
  const out: { heading: string; lines: string[]; checklist?: boolean }[] = [];
  if (t.kind === "auftrag") {
    const facts = [
      t.orderTypeName ? `Auftragsart: ${t.orderTypeName}` : null,
      c.start_time ? `Beginn: ${c.start_time} Uhr` : "Beginn: wird beim Anlegen festgelegt",
      `Dauer: ${formatMinutes(c.duration_min)}`,
      c.setup_min ? `Aufbau: ${formatMinutes(c.setup_min)} vorher` : null,
      c.teardown_min ? `Abbau: ${formatMinutes(c.teardown_min)} danach` : null,
      c.location ? `Ort: ${c.location}` : null,
      c.client ? `Auftraggeber: ${c.client}` : null,
      c.priority && c.priority !== "mittel" ? `Priorität: ${c.priority}` : null,
    ].filter(Boolean) as string[];
    out.push({ heading: "Eckdaten", lines: facts });
  }
  if (c.body.trim()) out.push({ heading: t.kind === "nachricht" ? "Text" : "Beschreibung", lines: c.body.split(/\r?\n/) });
  if (c.requirements?.trim()) out.push({ heading: "Technische Anforderungen", lines: c.requirements.split(/\r?\n/) });
  if (c.setup_plan?.trim()) out.push({ heading: "Aufbauplan", lines: c.setup_plan.split(/\r?\n/) });
  if (c.items?.length) out.push({ heading: "Geräte", lines: c.items.map((i) => `${i.qty}× ${t.itemNames?.[i.item_id] ?? "Gerät (nicht mehr im Inventar)"}`) });
  if (c.checklist.length) out.push({ heading: "Checkliste", lines: c.checklist, checklist: true });
  return out;
}

export function toPlainText(t: ExportInput): string {
  const parts = [t.title, `${t.typeLabel}${t.description ? ` – ${t.description}` : ""}`, ""];
  for (const s of exportSections(t)) {
    parts.push(s.heading.toUpperCase());
    parts.push(...s.lines.map((l) => (s.checklist ? `[ ] ${l}` : l)));
    parts.push("");
  }
  return parts.join("\n").trimEnd() + "\n";
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** HTML, das Word als .doc öffnet (ohne Zusatzbibliothek). */
export function toWordHtml(t: ExportInput): string {
  const body = exportSections(t)
    .map((s) => `<h2>${esc(s.heading)}</h2>${s.checklist
      ? `<ul>${s.lines.map((l) => `<li>&#9744; ${esc(l)}</li>`).join("")}</ul>`
      : s.lines.map((l) => `<p>${esc(l) || "&nbsp;"}</p>`).join("")}`)
    .join("");
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${esc(t.title)}</title>`
    + `<style>body{font-family:Calibri,Arial,sans-serif;font-size:11pt}h1{font-size:18pt}h2{font-size:13pt;margin-top:14pt}ul{list-style:none;padding-left:0}</style></head>`
    + `<body><h1>${esc(t.title)}</h1><p><i>${esc(t.typeLabel)}${t.description ? ` – ${esc(t.description)}` : ""}</i></p>${body}</body></html>`;
}

/** Dateiname ohne Sonderzeichen. */
export function exportFileName(title: string, ext: string): string {
  const base = title.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  return `${base || "vorlage"}.${ext}`;
}

/** Aus „Vorlage …“-Befehlen: Name der Vorlage. */
export function templateNameFrom(text: string): string | null {
  const m = /\b(?:aus|mit|nach|von)\s+(?:der\s+)?vorlage\s+[„"“»']?([^„"“”«'.,;!?]+?)[“”"«']?(?=\s+(?:am|an|fuer|für|um|ab|im|in|auf|mit|dabei|,|\.)\b|[.,;!?]|$)/i.exec(text);
  const name = m?.[1]?.trim();
  return name && name.length >= 2 ? name.slice(0, 80) : null;
}
