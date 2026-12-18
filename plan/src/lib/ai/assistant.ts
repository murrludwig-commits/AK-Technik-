// KI-Assistent: versteht Aufgaben, schlägt Aktionen vor und führt normale, rückgängig machbare
// Änderungen selbst aus. Wichtige Änderungen (Löschen, Archivieren) brauchen eine Bestätigung.
import { db, uid } from "../db";
import { PHASE_LABEL, PHASES, type EventItem, type Phase } from "../types";
import { createEvent, setArchived, trashEvents, updateEvent } from "../events";
import { addFile, createDocx, updateFileMeta } from "../files";
import { createPoster, templateFromEvent } from "../poster";
import { createFloorplan } from "../floorplan";
import { logHistory } from "../history";
import { notify } from "../notify";
import { extractJson, runAI, type AIMessage } from "./providers";

export type AssistantAction =
  | { type: "create_event"; data: Partial<EventItem> }
  | { type: "update_event"; id: string; data: Partial<EventItem> }
  | { type: "add_reminder"; eventId: string; at: string; text: string; kind?: "event" | "task" | "deadline" }
  | { type: "archive_event"; id: string }
  | { type: "delete_event"; id: string }
  | { type: "create_document"; name: string; content: string; format?: "txt" | "md" | "docx"; eventId?: string }
  | { type: "tag_file"; id: string; tags: string[]; summary?: string }
  | { type: "create_poster"; eventId: string; style?: "klassisch" | "modern" | "minimal" }
  | { type: "create_floorplan"; name: string; eventId?: string };

export const IMPORTANT: AssistantAction["type"][] = ["archive_event", "delete_event"];

export function describeAction(a: AssistantAction, events: EventItem[]): string {
  const ev = (id: string) => events.find((e) => e.id === id)?.name ?? "unbekannte Veranstaltung";
  switch (a.type) {
    case "create_event":
      return `Veranstaltung anlegen: „${a.data.name ?? "Neu"}“${a.data.date ? ` am ${a.data.date}` : ""}`;
    case "update_event":
      return `„${ev(a.id)}“ ändern: ${Object.keys(a.data).join(", ")}`;
    case "add_reminder":
      return `Erinnerung für „${ev(a.eventId)}“: ${a.text} (${a.at.replace("T", " ")})`;
    case "archive_event":
      return `„${ev(a.id)}“ archivieren`;
    case "delete_event":
      return `„${ev(a.id)}“ löschen (in den Papierkorb)`;
    case "create_document":
      return `Dokument erstellen: ${a.name}`;
    case "tag_file":
      return `Datei verschlagworten: ${a.tags.join(", ")}`;
    case "create_poster":
      return `Plakat für „${ev(a.eventId)}“ anlegen`;
    case "create_floorplan":
      return `Grundriss anlegen: ${a.name}`;
  }
}

const ALLOWED_EVENT_KEYS: (keyof EventItem)[] = ["name", "description", "date", "endDate", "start", "end", "location", "phase", "responsible", "equipment", "customFields", "categoryId", "favorite"];

function cleanEventData(d: Record<string, unknown>): Partial<EventItem> {
  const out: Record<string, unknown> = {};
  for (const k of ALLOWED_EVENT_KEYS) if (k in d) out[k] = d[k];
  if (out.phase && !PHASES.includes(out.phase as Phase)) delete out.phase;
  if (out.date && !/^\d{4}-\d{2}-\d{2}$/.test(String(out.date))) delete out.date;
  if (out.endDate && !/^\d{4}-\d{2}-\d{2}$/.test(String(out.endDate))) delete out.endDate;
  for (const k of ["start", "end"]) if (out[k] && !/^\d{2}:\d{2}$/.test(String(out[k]))) delete out[k];
  for (const k of ["responsible", "equipment"]) if (out[k] && !Array.isArray(out[k])) delete out[k];
  return out as Partial<EventItem>;
}

export function parseActions(raw: unknown): AssistantAction[] {
  if (!Array.isArray(raw)) return [];
  const out: AssistantAction[] = [];
  for (const r of raw.slice(0, 20)) {
    if (!r || typeof r !== "object") continue;
    const a = r as Record<string, unknown>;
    const s = (v: unknown) => (typeof v === "string" ? v : "");
    switch (a.type) {
      case "create_event":
        out.push({ type: "create_event", data: cleanEventData((a.data as Record<string, unknown>) ?? {}) });
        break;
      case "update_event":
        if (s(a.id)) out.push({ type: "update_event", id: s(a.id), data: cleanEventData((a.data as Record<string, unknown>) ?? {}) });
        break;
      case "add_reminder":
        if (s(a.eventId) && s(a.at)) out.push({ type: "add_reminder", eventId: s(a.eventId), at: s(a.at).slice(0, 16), text: s(a.text), kind: ["event", "task", "deadline"].includes(s(a.kind)) ? (s(a.kind) as "task") : "event" });
        break;
      case "archive_event":
      case "delete_event":
        if (s(a.id)) out.push({ type: a.type, id: s(a.id) });
        break;
      case "create_document":
        if (s(a.name)) out.push({ type: "create_document", name: s(a.name), content: s(a.content), format: (["txt", "md", "docx"].includes(s(a.format)) ? s(a.format) : "md") as "md", eventId: s(a.eventId) || undefined });
        break;
      case "tag_file":
        if (s(a.id) && Array.isArray(a.tags)) out.push({ type: "tag_file", id: s(a.id), tags: (a.tags as unknown[]).map(String).slice(0, 10), summary: s(a.summary) || undefined });
        break;
      case "create_poster":
        if (s(a.eventId)) out.push({ type: "create_poster", eventId: s(a.eventId), style: (["klassisch", "modern", "minimal"].includes(s(a.style)) ? s(a.style) : "klassisch") as "klassisch" });
        break;
      case "create_floorplan":
        out.push({ type: "create_floorplan", name: s(a.name) || "Grundriss", eventId: s(a.eventId) || undefined });
        break;
    }
  }
  return out;
}

/** Führt eine Aktion aus. Rückgabe: Beschreibung + Link zum Ergebnis. Alles wird im Verlauf protokolliert. */
export async function executeAction(a: AssistantAction): Promise<{ text: string; link?: string }> {
  switch (a.type) {
    case "create_event": {
      const ev = await createEvent(a.data, "ai");
      return { text: `Veranstaltung „${ev.name}“ angelegt`, link: `/veranstaltungen/${ev.id}` };
    }
    case "update_event": {
      const ev = await updateEvent(a.id, a.data, "ai", `KI-Änderung an Veranstaltung`);
      return { text: `„${ev.name}“ aktualisiert`, link: `/veranstaltungen/${ev.id}` };
    }
    case "add_reminder": {
      const ev = await db.events.get(a.eventId);
      if (!ev) throw new Error("Veranstaltung nicht gefunden.");
      await updateEvent(ev.id, { reminders: [...ev.reminders, { id: uid(), at: a.at, text: a.text, kind: a.kind ?? "event", done: false }] }, "ai", `KI: Erinnerung hinzugefügt (${ev.name})`);
      return { text: `Erinnerung für „${ev.name}“ angelegt`, link: `/veranstaltungen/${ev.id}` };
    }
    case "archive_event":
      await setArchived([a.id], true, "ai");
      return { text: "Veranstaltung archiviert", link: "/archiv" };
    case "delete_event":
      await trashEvents([a.id], "ai");
      return { text: "Veranstaltung in den Papierkorb verschoben", link: "/papierkorb" };
    case "create_document": {
      const fmt = a.format ?? "md";
      const name = /\.\w+$/.test(a.name) ? a.name : `${a.name}.${fmt}`;
      const blob = fmt === "docx" ? await createDocx(a.name.replace(/\.\w+$/, ""), a.content) : new Blob([a.content], { type: fmt === "md" ? "text/markdown" : "text/plain" });
      const f = await addFile(blob, name, { eventIds: a.eventId ? [a.eventId] : [], tags: ["KI-erstellt"] });
      if (a.eventId) {
        const ev = await db.events.get(a.eventId);
        if (ev) await db.events.update(ev.id, { documentIds: [...ev.documentIds, f.id] });
      }
      return { text: `Dokument „${name}“ erstellt`, link: `/dateien?datei=${f.id}` };
    }
    case "tag_file": {
      const f = await db.files.get(a.id);
      if (!f) throw new Error("Datei nicht gefunden.");
      await updateFileMeta(a.id, { tags: [...new Set([...f.tags, ...a.tags])], summary: a.summary ?? f.summary }, "ai");
      return { text: `„${f.name}“ verschlagwortet`, link: `/dateien?datei=${f.id}` };
    }
    case "create_poster": {
      const ev = await db.events.get(a.eventId);
      const p = await createPoster({ name: `Plakat – ${ev?.name ?? "Veranstaltung"}`, eventId: a.eventId });
      const t = templateFromEvent(a.style ?? "klassisch", p, ev);
      await db.posters.update(p.id, t);
      await logHistory({ entity: "poster", entityId: p.id, action: "create", label: `KI: Plakat angelegt (${p.name})`, source: "ai" });
      return { text: `Plakat „${p.name}“ angelegt (Vorlage – im Editor mit KI verfeinerbar)`, link: `/plakate/${p.id}` };
    }
    case "create_floorplan": {
      const p = await createFloorplan({ name: a.name, eventId: a.eventId });
      return { text: `Grundriss „${p.name}“ angelegt`, link: `/grundrisse/${p.id}` };
    }
  }
}

async function buildContext(focusEventId?: string): Promise<string> {
  const events = await db.events.filter((e) => !e.deletedAt).toArray();
  const files = await db.files.filter((f) => !f.deletedAt).toArray();
  const posters = await db.posters.filter((p) => !p.deletedAt).toArray();
  const plans = await db.floorplans.filter((p) => !p.deletedAt).toArray();
  const cats = await db.categories.toArray();
  const lines = [
    `Heute ist ${new Date().toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric" })} (${new Date().toISOString().slice(0, 10)}).`,
    `Phasen: ${PHASES.map((p) => `${p} (${PHASE_LABEL[p]})`).join(", ")}.`,
    `Kategorien: ${cats.map((c) => `${c.id}=${c.name}`).join(", ") || "keine"}.`,
    "Veranstaltungen (id | name | datum | zeit | ort | phase | archiviert):",
    ...events.slice(0, 300).map((e) => `${e.id} | ${e.name} | ${e.date} | ${e.start}-${e.end} | ${e.location} | ${e.phase} | ${e.archived ? "ja" : "nein"}`),
    "Dateien (id | name | tags):",
    ...files.slice(0, 200).map((f) => `${f.id} | ${f.name} | ${f.tags.join(", ")}`),
    `Plakate: ${posters.map((p) => p.name).join("; ") || "keine"}`,
    `Grundrisse: ${plans.map((p) => p.name).join("; ") || "keine"}`,
  ];
  if (focusEventId) {
    const ev = events.find((e) => e.id === focusEventId);
    if (ev) {
      const docs = files.filter((f) => ev.documentIds.includes(f.id));
      lines.push(
        "\nAKTUELL GEÖFFNETE VERANSTALTUNG (Details):",
        JSON.stringify({ ...ev, imageIds: undefined }, null, 1),
        ...docs.map((d) => `Dokument „${d.name}“:\n${(d.text ?? "").slice(0, 6000)}`),
      );
    }
  }
  return lines.join("\n");
}

const SYSTEM = `Du bist der KI-Assistent von „AK Technik Plan“, einer persönlichen Planungs-App für Veranstaltungen (Veranstaltungsverwaltung, Plakatdesigner, Grundriss-/3D-Planer, Dateiverwaltung). Du sprichst Deutsch, bist präzise und hilfsbereit.

Du kannst Aktionen in der App ausführen. Antworte IMMER als JSON:
{"reply": "Antwort an den Benutzer (Markdown erlaubt)", "actions": [ … ]}

Verfügbare Aktionen:
- {"type":"create_event","data":{"name","description","date":"YYYY-MM-DD","endDate","start":"HH:MM","end":"HH:MM","location","phase","responsible":[],"equipment":[],"categoryId"}}
- {"type":"update_event","id":"…","data":{…nur geänderte Felder…}}
- {"type":"add_reminder","eventId":"…","at":"YYYY-MM-DDTHH:MM","text":"…","kind":"event"|"task"|"deadline"}
- {"type":"archive_event","id":"…"}
- {"type":"delete_event","id":"…"}
- {"type":"create_document","name":"…","content":"…","format":"md"|"txt"|"docx","eventId":"…"}
- {"type":"tag_file","id":"…","tags":["…"],"summary":"…"}
- {"type":"create_poster","eventId":"…","style":"klassisch"|"modern"|"minimal"}
- {"type":"create_floorplan","name":"…","eventId":"…"}

Regeln:
- Führe Aktionen nur aus, wenn der Benutzer etwas erledigt haben möchte. Bei reinen Fragen: "actions": [].
- Verwende nur IDs aus dem Kontext. Erfinde keine Fakten; frage nach, wenn Angaben fehlen.
- Löschen/Archivieren nur auf ausdrücklichen Wunsch (der Benutzer muss dies zusätzlich bestätigen).
- Weise auf Fehler, Widersprüche oder fehlende Angaben hin (z. B. Ende vor Beginn, Termin in der Vergangenheit, fehlender Ort).
- Es gibt keinen separaten Ablaufplan-Bereich; Phasen dienen nur dem Status.`;

export interface AssistantTurn {
  reply: string;
  actions: AssistantAction[];
}

export async function askAssistant(history: AIMessage[], focusEventId?: string): Promise<AssistantTurn> {
  const ctx = await buildContext(focusEventId);
  const text = await runAI("chat", {
    system: `${SYSTEM}\n\n--- APP-KONTEXT ---\n${ctx}`,
    messages: history,
    json: true,
  });
  try {
    const o = extractJson<{ reply?: string; actions?: unknown }>(text);
    return { reply: String(o.reply ?? ""), actions: parseActions(o.actions) };
  } catch {
    // Antwort ohne JSON: als reine Textantwort anzeigen, keine Aktionen
    return { reply: text, actions: [] };
  }
}

export async function noteAiHint(title: string, body: string) {
  await notify("ai", title, body);
}
