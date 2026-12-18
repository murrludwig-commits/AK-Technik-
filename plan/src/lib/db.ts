// Lokale Datenbank (IndexedDB über Dexie). Es gibt keinen Server und keine Cloud.
import Dexie, { type Table } from "dexie";
import type {
  AppNotification,
  BackupRecord,
  Category,
  CustomFont,
  EventItem,
  FileItem,
  FileVersion,
  FloorPlan,
  Folder,
  HistoryEntry,
  LibraryItem,
  Poster,
} from "./types";

export interface KV {
  key: string;
  value: unknown;
}

export interface SecretRecord {
  id: string; // Anbieter-ID
  iv: ArrayBuffer;
  data: ArrayBuffer;
}

class PlanDB extends Dexie {
  events!: Table<EventItem, string>;
  categories!: Table<Category, string>;
  posters!: Table<Poster, string>;
  fonts!: Table<CustomFont, string>;
  floorplans!: Table<FloorPlan, string>;
  library!: Table<LibraryItem, string>;
  files!: Table<FileItem, string>;
  fileVersions!: Table<FileVersion, string>;
  folders!: Table<Folder, string>;
  history!: Table<HistoryEntry, string>;
  notifications!: Table<AppNotification, string>;
  backups!: Table<BackupRecord, string>;
  kv!: Table<KV, string>;
  secrets!: Table<SecretRecord, string>;

  constructor() {
    super("ak-technik-plan");
    this.version(1).stores({
      events: "id, date, phase, categoryId, archived, favorite, updatedAt, deletedAt",
      categories: "id, scope",
      posters: "id, eventId, updatedAt, deletedAt",
      fonts: "id, family",
      floorplans: "id, eventId, updatedAt, deletedAt",
      library: "id, category",
      files: "id, folderId, categoryId, *tags, *eventIds, updatedAt, deletedAt",
      fileVersions: "id, fileId",
      folders: "id, parentId",
      history: "id, at, entity, entityId",
      notifications: "id, at, type, read",
      backups: "id, at, kind",
      kv: "key",
      secrets: "id",
    });
  }
}

export const db = new PlanDB();

/** Tabellen, die in ein Backup gehören (Geheimnisse und Backups selbst nicht). */
export const BACKUP_TABLES = [
  "events",
  "categories",
  "posters",
  "fonts",
  "floorplans",
  "library",
  "files",
  "fileVersions",
  "folders",
  "history",
  "notifications",
  "kv",
] as const;
export type BackupTable = (typeof BACKUP_TABLES)[number];

export function uid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function nowIso(): string {
  return new Date().toISOString();
}

export async function kvGet<T>(key: string, fallback: T): Promise<T> {
  const row = await db.kv.get(key);
  return row === undefined ? fallback : (row.value as T);
}

export async function kvSet(key: string, value: unknown): Promise<void> {
  await db.kv.put({ key, value });
}

/** Browser bitten, den Speicher nicht automatisch zu leeren (wichtig auf iPad/Safari). */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (navigator.storage?.persist) {
      if (await navigator.storage.persisted()) return true;
      return await navigator.storage.persist();
    }
  } catch {
    /* ignorieren */
  }
  return false;
}

export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  try {
    const e = await navigator.storage?.estimate?.();
    if (e) return { usage: e.usage ?? 0, quota: e.quota ?? 0 };
  } catch {
    /* ignorieren */
  }
  return null;
}
