// Veranstaltungen: Anlegen, Ändern, Duplizieren, Archivieren, Löschen (Papierkorb), Wiederherstellen.
import { db, nowIso, uid } from "./db";
import { logHistory } from "./history";
import { notify } from "./notify";
import { preChangeBackup } from "./backup";
import type { EventItem, HistoryEntry } from "./types";

type Source = HistoryEntry["source"];

export function blankEvent(patch: Partial<EventItem> = {}): EventItem {
  const now = nowIso();
  return {
    id: uid(),
    name: "Neue Veranstaltung",
    description: "",
    date: new Date().toISOString().slice(0, 10),
    start: "18:00",
    end: "22:00",
    location: "",
    phase: "vorbereitung",
    responsible: [],
    equipment: [],
    customFields: {},
    imageIds: [],
    documentIds: [],
    linkedEventIds: [],
    reminders: [],
    recurrence: { freq: "none", interval: 1 },
    archived: false,
    favorite: false,
    createdAt: now,
    updatedAt: now,
    ...patch,
  };
}

export async function createEvent(patch: Partial<EventItem>, source: Source = "user"): Promise<EventItem> {
  const ev = blankEvent(patch);
  await db.events.add(ev);
  await logHistory({ entity: "event", entityId: ev.id, action: "create", label: `Veranstaltung erstellt: ${ev.name}`, source, after: ev });
  return ev;
}

export async function updateEvent(id: string, patch: Partial<EventItem>, source: Source = "user", label?: string): Promise<EventItem> {
  const before = await db.events.get(id);
  if (!before) throw new Error("Veranstaltung nicht gefunden.");
  const after: EventItem = { ...before, ...patch, id, updatedAt: nowIso() };
  await db.events.put(after);
  // Schnell aufeinanderfolgende Bearbeitungen (Autospeichern) zu einem Verlaufseintrag zusammenfassen
  const last = await db.history.where("entityId").equals(id).reverse().sortBy("at").then((l) => l[0]);
  if (last && !last.undone && last.action === "update" && last.source === source && source === "user" && !label && Date.now() - Date.parse(last.at) < 3 * 60_000) {
    await db.history.update(last.id, { after, label: `Veranstaltung geändert: ${after.name}` });
  } else {
    await logHistory({ entity: "event", entityId: id, action: "update", label: label ?? `Veranstaltung geändert: ${after.name}`, source, before, after });
  }
  if (source === "ai") await notify("change", `KI hat „${after.name}“ geändert`, "Im Verlauf rückgängig machbar.", `/veranstaltungen/${id}`);
  return after;
}

export async function duplicateEvent(id: string): Promise<EventItem> {
  const src = await db.events.get(id);
  if (!src) throw new Error("Veranstaltung nicht gefunden.");
  const { id: _old, createdAt: _c, updatedAt: _u, ...rest } = src;
  void _old;
  void _c;
  void _u;
  return createEvent({
    ...rest,
    name: `${src.name} (Kopie)`,
    archived: false,
    favorite: false,
    reminders: src.reminders.map((r) => ({ ...r, id: uid(), done: false, notified: false })),
  });
}

export async function setArchived(ids: string[], archived: boolean, source: Source = "user") {
  for (const id of ids) {
    const before = await db.events.get(id);
    if (!before) continue;
    const after = { ...before, archived, updatedAt: nowIso() };
    await db.events.put(after);
    await logHistory({
      entity: "event",
      entityId: id,
      action: archived ? "archive" : "unarchive",
      label: `${archived ? "Archiviert" : "Aus Archiv geholt"}: ${before.name}`,
      source,
      before,
      after,
    });
  }
}

/** In den Papierkorb verschieben (wiederherstellbar). */
export async function trashEvents(ids: string[], source: Source = "user") {
  await preChangeBackup(`${ids.length} Veranstaltung(en) löschen`);
  for (const id of ids) {
    const before = await db.events.get(id);
    if (!before) continue;
    const after = { ...before, deletedAt: nowIso() };
    await db.events.put(after);
    await logHistory({ entity: "event", entityId: id, action: "delete", label: `Gelöscht: ${before.name}`, source, before, after, important: true });
  }
}

export async function restoreEvents(ids: string[]) {
  for (const id of ids) {
    const before = await db.events.get(id);
    if (!before) continue;
    const after = { ...before, deletedAt: undefined };
    await db.events.put(after);
    await logHistory({ entity: "event", entityId: id, action: "restore", label: `Wiederhergestellt: ${before.name}`, source: "user", before, after });
  }
}

export async function bulkUpdateEvents(ids: string[], patch: Partial<EventItem>) {
  for (const id of ids) await updateEvent(id, patch, "user", "Mehrfachbearbeitung");
}

/** Erinnerungen prüfen (läuft, solange die App geöffnet ist). */
export async function checkReminders(): Promise<void> {
  const now = Date.now();
  const events = await db.events.filter((e) => !e.deletedAt && !e.archived && e.reminders?.length > 0).toArray();
  for (const ev of events) {
    let changed = false;
    const reminders = ev.reminders.map((r) => {
      if (!r.done && !r.notified && Date.parse(r.at) <= now) {
        changed = true;
        const type = r.kind === "task" ? "task" : r.kind === "deadline" ? "deadline" : "event";
        void notify(type, `${r.kind === "deadline" ? "Frist" : "Erinnerung"}: ${ev.name}`, r.text || "", `/veranstaltungen/${ev.id}`);
        return { ...r, notified: true };
      }
      return r;
    });
    if (changed) await db.events.update(ev.id, { reminders });
  }
}

export function isActive(e: EventItem) {
  return !e.deletedAt && !e.archived;
}
