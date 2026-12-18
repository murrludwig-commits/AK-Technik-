// Verlauf wichtiger Änderungen + Rückgängig machen.
// Jede Änderung an Veranstaltungen, Plakaten, Grundrissen und Dateien wird mit Vorher/Nachher protokolliert.
import { db, nowIso, uid } from "./db";
import type { HistoryEntry } from "./types";

type Entity = HistoryEntry["entity"];

const TABLE: Partial<Record<Entity, "events" | "posters" | "floorplans" | "files" | "folders" | "categories">> = {
  event: "events",
  poster: "posters",
  floorplan: "floorplans",
  file: "files",
  folder: "folders",
  category: "categories",
};

/** Dateiinhalte (Blobs) nicht doppelt in den Verlauf schreiben. */
function slim(v: unknown): unknown {
  if (v && typeof v === "object" && "blob" in (v as Record<string, unknown>)) {
    const { blob: _b, ...rest } = v as Record<string, unknown>;
    void _b;
    return rest;
  }
  return v;
}

export async function logHistory(e: Omit<HistoryEntry, "id" | "at">): Promise<HistoryEntry> {
  const entry: HistoryEntry = { id: uid(), at: nowIso(), ...e, before: slim(e.before), after: slim(e.after) };
  await db.history.add(entry);
  // Verlauf begrenzen
  const count = await db.history.count();
  if (count > 2000) {
    const old = await db.history.orderBy("at").limit(count - 2000).primaryKeys();
    await db.history.bulkDelete(old);
  }
  return entry;
}

/** Macht einen Verlaufseintrag rückgängig, indem der Vorher-Zustand wiederhergestellt wird. */
export async function undoHistory(id: string): Promise<string> {
  const entry = await db.history.get(id);
  if (!entry) throw new Error("Verlaufseintrag nicht gefunden.");
  if (entry.undone) throw new Error("Dieser Schritt wurde bereits rückgängig gemacht.");
  const tableName = TABLE[entry.entity];
  if (!tableName) throw new Error("Dieser Eintrag kann nicht automatisch rückgängig gemacht werden.");
  const table = db.table(tableName);

  if (entry.action === "create") {
    // Erstellt → wieder entfernen (in den Papierkorb, nicht endgültig)
    const cur = await table.get(entry.entityId);
    if (cur) {
      if (tableName === "folders" || tableName === "categories") await table.delete(entry.entityId);
      else await table.put({ ...cur, deletedAt: nowIso() });
    }
  } else if (entry.before) {
    const cur = await table.get(entry.entityId);
    const restored = { ...(entry.before as object) } as Record<string, unknown>;
    // Blob der Datei beibehalten (nicht im Verlauf gespeichert)
    if (cur && "blob" in cur && !("blob" in restored)) restored.blob = (cur as Record<string, unknown>).blob;
    if (tableName === "files" && !restored.blob) throw new Error("Dateiinhalt nicht mehr vorhanden.");
    await table.put(restored);
  } else {
    throw new Error("Für diesen Eintrag ist kein Vorher-Zustand gespeichert.");
  }
  await db.history.update(id, { undone: true });
  await logHistory({
    entity: entry.entity,
    entityId: entry.entityId,
    action: "restore",
    label: `Rückgängig: ${entry.label}`,
    source: "user",
  });
  return entry.label;
}
