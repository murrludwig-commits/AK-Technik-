// Backup-System: komplette lokale Sicherung, optional mit Passwort verschlüsselt,
// mit Prüfsumme zur Erkennung beschädigter Dateien. Funktioniert ohne Cloud.
import { gunzipSync, gzipSync, strFromU8, strToU8 } from "fflate";
import { BACKUP_TABLES, type BackupTable, db, kvGet, kvSet, nowIso, uid } from "./db";
import { decryptWithPassword, encryptWithPassword, loadSecret, sha256Hex } from "./crypto";
import { loadSettings } from "./settings";
import { logHistory } from "./history";
import { notify } from "./notify";
import { inArtifact } from "./platform";
import type { BackupRecord } from "./types";

const MAGIC = "AKPLANB1";
const SKIP_KV = new Set(["deviceKey", "backupDir", "emailPending", "backupMeta"]);

export interface BackupHeader {
  format: 1;
  app: "AK Technik Plan";
  createdAt: string;
  kind: BackupRecord["kind"] | "export";
  label: string;
  encrypted: boolean;
  checksum: string; // SHA-256 der gespeicherten Nutzdaten
  counts: Record<string, number>;
}

export type BackupData = Partial<Record<BackupTable, Record<string, unknown>[]>>;

// ---------- Serialisierung (Blobs → Base64) ----------

async function blobToB64(b: Blob): Promise<string> {
  const buf = new Uint8Array(await b.arrayBuffer());
  let s = "";
  const chunk = 0x8000;
  for (let i = 0; i < buf.length; i += chunk) s += String.fromCharCode(...buf.subarray(i, i + chunk));
  return btoa(s);
}

function b64ToBlob(b64: string, type: string): Blob {
  const bin = atob(b64);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Blob([u], { type });
}

async function serialize(v: unknown): Promise<unknown> {
  if (v instanceof Blob) return { __blob: await blobToB64(v), type: v.type };
  if (Array.isArray(v)) return Promise.all(v.map(serialize));
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v)) out[k] = await serialize(val);
    return out;
  }
  return v;
}

function deserialize(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(deserialize);
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (typeof o.__blob === "string") return b64ToBlob(o.__blob, String(o.type ?? ""));
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(o)) out[k] = deserialize(val);
    return out;
  }
  return v;
}

// ---------- Container ----------

function packContainer(header: BackupHeader, payload: Uint8Array): Uint8Array {
  const h = strToU8(JSON.stringify(header));
  const out = new Uint8Array(8 + 4 + h.length + payload.length);
  out.set(strToU8(MAGIC), 0);
  new DataView(out.buffer).setUint32(8, h.length);
  out.set(h, 12);
  out.set(payload, 12 + h.length);
  return out;
}

export function readHeader(bytes: Uint8Array): { header: BackupHeader; payload: Uint8Array } {
  if (bytes.length < 12 || strFromU8(bytes.subarray(0, 8)) !== MAGIC)
    throw new Error("Keine gültige AK-Technik-Plan-Sicherung (Dateikennung fehlt).");
  const len = new DataView(bytes.buffer, bytes.byteOffset).getUint32(8);
  if (12 + len > bytes.length) throw new Error("Sicherung ist abgeschnitten oder beschädigt.");
  let header: BackupHeader;
  try {
    header = JSON.parse(strFromU8(bytes.subarray(12, 12 + len)));
  } catch {
    throw new Error("Kopfbereich der Sicherung ist beschädigt.");
  }
  return { header, payload: bytes.subarray(12 + len) };
}

export async function buildBackupBytes(
  data: BackupData,
  opts: { kind: BackupHeader["kind"]; label: string; password?: string },
): Promise<{ bytes: Uint8Array; header: BackupHeader }> {
  const ser = await serialize(data);
  let payload: Uint8Array = gzipSync(strToU8(JSON.stringify(ser)), { level: 6 });
  if (opts.password) payload = await encryptWithPassword(payload, opts.password);
  const counts: Record<string, number> = {};
  for (const [k, rows] of Object.entries(data)) counts[k] = rows?.length ?? 0;
  const header: BackupHeader = {
    format: 1,
    app: "AK Technik Plan",
    createdAt: nowIso(),
    kind: opts.kind,
    label: opts.label,
    encrypted: !!opts.password,
    checksum: await sha256Hex(payload),
    counts,
  };
  return { bytes: packContainer(header, payload), header };
}

/** Prüft die Prüfsumme (und bei unverschlüsselten Sicherungen auch Entpacken + Lesen). */
export async function verifyBackupBytes(bytes: Uint8Array): Promise<{ ok: boolean; reason?: string; header?: BackupHeader }> {
  try {
    const { header, payload } = readHeader(bytes);
    if ((await sha256Hex(payload)) !== header.checksum) return { ok: false, reason: "Prüfsumme stimmt nicht – Datei ist beschädigt.", header };
    if (!header.encrypted) JSON.parse(strFromU8(gunzipSync(payload)));
    return { ok: true, header };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e) };
  }
}

export async function parseBackupBytes(bytes: Uint8Array, password?: string): Promise<{ header: BackupHeader; data: BackupData }> {
  const { header, payload } = readHeader(bytes);
  if ((await sha256Hex(payload)) !== header.checksum) throw new Error("Prüfsumme stimmt nicht – die Sicherung ist beschädigt.");
  let raw = payload;
  if (header.encrypted) {
    if (!password) throw new Error("Diese Sicherung ist verschlüsselt. Bitte Passwort eingeben.");
    try {
      raw = await decryptWithPassword(payload, password);
    } catch {
      throw new Error("Passwort falsch oder Sicherung beschädigt.");
    }
  }
  const data = deserialize(JSON.parse(strFromU8(gunzipSync(raw)))) as BackupData;
  return { header, data };
}

// ---------- Komplette Datenbank ----------

export async function collectAllData(): Promise<BackupData> {
  const data: BackupData = {};
  for (const t of BACKUP_TABLES) {
    let rows = (await db.table(t).toArray()) as Record<string, unknown>[];
    if (t === "kv") rows = rows.filter((r) => !SKIP_KV.has(String(r.key)));
    data[t] = rows;
  }
  return data;
}

async function backupPassword(): Promise<string | undefined> {
  const s = await loadSettings();
  if (!s.backup.encrypt) return undefined;
  const pw = await loadSecret("backupPassword");
  if (!pw) throw new Error("Verschlüsselung ist aktiv, aber kein Backup-Passwort gespeichert (Einstellungen → Backup).");
  return pw;
}

export interface BackupMeta {
  lastDaily?: string;
  lastWeekly?: string;
  lastAt?: string;
  lastError?: string;
  lastExternal?: string;
}

export async function getBackupMeta(): Promise<BackupMeta> {
  return kvGet<BackupMeta>("backupMeta", {});
}

async function setBackupMeta(patch: Partial<BackupMeta>) {
  await kvSet("backupMeta", { ...(await getBackupMeta()), ...patch });
}

export async function createBackup(kind: BackupRecord["kind"], label: string): Promise<BackupRecord> {
  try {
    const password = await backupPassword();
    const data = await collectAllData();
    const { bytes, header } = await buildBackupBytes(data, { kind, label, password });
    const rec: BackupRecord = {
      id: uid(),
      at: header.createdAt,
      kind,
      label,
      size: bytes.length,
      encrypted: header.encrypted,
      checksum: header.checksum,
      data: new Blob([bytes as BlobPart], { type: "application/octet-stream" }),
    };
    // Sofort prüfen (automatische Backup-Prüfung)
    const v = await verifyBackupBytes(bytes);
    rec.verified = v.ok ? "ok" : "corrupt";
    rec.verifiedAt = nowIso();
    await db.backups.add(rec);
    await applyRetention();
    const patch: Partial<BackupMeta> = { lastAt: rec.at, lastError: undefined };
    if (kind === "daily") patch.lastDaily = rec.at;
    if (kind === "weekly") patch.lastWeekly = rec.at;
    await setBackupMeta(patch);
    // Zusätzlich in einen gewählten Ordner schreiben (USB, externe Festplatte, SD-Karte …)
    const dir = await getBackupDirectory();
    if (dir && kind !== "pre-change") {
      try {
        if (await ensureDirPermission(dir, false)) {
          await writeFileToDirectory(dir, backupFileName(rec), bytes);
          await setBackupMeta({ lastExternal: nowIso() });
        }
      } catch (e) {
        await notify("backup", "Backup konnte nicht in den externen Ordner geschrieben werden", String(e));
      }
    }
    if (kind !== "pre-change" && kind !== "close") await notify("backup", `Backup erstellt: ${label}`, formatBytes(rec.size));
    return rec;
  } catch (e) {
    await setBackupMeta({ lastError: e instanceof Error ? e.message : String(e) });
    await notify("error", "Backup fehlgeschlagen", e instanceof Error ? e.message : String(e), "/backup");
    throw e;
  }
}

async function applyRetention() {
  const s = await loadSettings();
  const keep = Math.max(3, s.backup.keep);
  const auto = await db.backups.orderBy("at").reverse().filter((b) => b.kind !== "manual").toArray();
  const remove = auto.slice(keep).map((b) => b.id);
  if (remove.length) await db.backups.bulkDelete(remove);
}

let lastPreChange = 0;
/** Sicherung vor wichtigen Änderungen (höchstens alle 5 Minuten). */
export async function preChangeBackup(reason: string): Promise<void> {
  const s = await loadSettings();
  if (!s.backup.beforeChanges) return;
  if (Date.now() - lastPreChange < 5 * 60_000) return;
  lastPreChange = Date.now();
  try {
    await createBackup("pre-change", `Vor Änderung: ${reason}`);
  } catch {
    /* Meldung erfolgt bereits in createBackup */
  }
}

/** Prüft beim Start und regelmäßig, ob tägliche/wöchentliche Sicherungen fällig sind. */
export async function runScheduledBackups(): Promise<void> {
  const s = await loadSettings();
  const meta = await getBackupMeta();
  const now = Date.now();
  const hasData = (await db.events.count()) + (await db.posters.count()) + (await db.floorplans.count()) + (await db.files.count()) > 0;
  if (!hasData) return;
  if (s.backup.weekly && (!meta.lastWeekly || now - Date.parse(meta.lastWeekly) > 7 * 86400_000)) {
    await createBackup("weekly", "Wöchentliche Sicherung").catch(() => {});
  } else if (s.backup.daily && (!meta.lastDaily || now - Date.parse(meta.lastDaily) > 86400_000)) {
    await createBackup("daily", "Tägliche Sicherung").catch(() => {});
  }
  if (s.backup.verifyAuto) await verifyAllBackups(true);
}

export async function verifyAllBackups(silent = false): Promise<{ ok: number; corrupt: number }> {
  let ok = 0;
  let corrupt = 0;
  for (const b of await db.backups.toArray()) {
    const bytes = new Uint8Array(await b.data.arrayBuffer());
    const v = await verifyBackupBytes(bytes);
    if (v.ok) ok++;
    else corrupt++;
    await db.backups.update(b.id, { verified: v.ok ? "ok" : "corrupt", verifiedAt: nowIso() });
  }
  if (corrupt > 0) await notify("error", `${corrupt} beschädigte Sicherung(en) gefunden`, "Bitte eine neue Sicherung erstellen.", "/backup");
  else if (!silent) await notify("backup", "Alle Sicherungen geprüft", `${ok} in Ordnung`);
  return { ok, corrupt };
}

// ---------- Wiederherstellung ----------

export async function restoreAll(data: BackupData): Promise<void> {
  await createBackup("pre-change", "Vor kompletter Wiederherstellung").catch(() => {});
  await db.transaction("rw", BACKUP_TABLES.map((t) => db.table(t)), async () => {
    for (const t of BACKUP_TABLES) {
      const rows = data[t];
      if (!rows) continue;
      const table = db.table(t);
      if (t === "kv") {
        // Geräteschlüssel und Ordnerzugriff behalten
        const keep = (await table.toArray()).filter((r) => SKIP_KV.has(String(r.key)));
        await table.clear();
        await table.bulkPut([...rows, ...keep]);
      } else {
        await table.clear();
        await table.bulkPut(rows);
      }
    }
  });
  await logHistory({ entity: "backup", entityId: "all", action: "restore", label: "Komplette App wiederhergestellt", source: "user", important: true });
}

/** Einzelnen Eintrag (Veranstaltung, Dokument, Plakat, Grundriss) aus einer Sicherung zurückholen. */
export async function restoreItem(data: BackupData, table: "events" | "files" | "posters" | "floorplans", id: string): Promise<string> {
  const row = data[table]?.find((r) => r.id === id);
  if (!row) throw new Error("Eintrag in der Sicherung nicht gefunden.");
  const restored = { ...row, deletedAt: undefined };
  await db.table(table).put(restored);
  if (table === "files") {
    const versions = data.fileVersions?.filter((v) => v.fileId === id) ?? [];
    if (versions.length) await db.table("fileVersions").bulkPut(versions);
  }
  const entity = ({ events: "event", files: "file", posters: "poster", floorplans: "floorplan" } as const)[table];
  const name = String(row.name ?? id);
  await logHistory({ entity, entityId: id, action: "restore", label: `Aus Sicherung wiederhergestellt: ${name}`, source: "user", after: restored });
  return name;
}

/** Import eines Projekt-Exports (fügt hinzu, überschreibt gleiche IDs). */
export async function importData(data: BackupData): Promise<number> {
  let n = 0;
  await db.transaction("rw", BACKUP_TABLES.filter((t) => t !== "kv").map((t) => db.table(t)), async () => {
    for (const t of BACKUP_TABLES) {
      if (t === "kv") continue;
      const rows = data[t];
      if (rows?.length) {
        await db.table(t).bulkPut(rows);
        n += rows.length;
      }
    }
  });
  await logHistory({ entity: "backup", entityId: "import", action: "import", label: `Import: ${n} Einträge`, source: "user" });
  return n;
}

// ---------- Speicherorte ----------

export function directoryPickerSupported(): boolean {
  if (inArtifact()) return false; // im Artefakt-Rahmen nicht erlaubt
  return typeof window !== "undefined" && "showDirectoryPicker" in window;
}

type DirHandle = FileSystemDirectoryHandle & {
  queryPermission?: (o: { mode: string }) => Promise<PermissionState>;
  requestPermission?: (o: { mode: string }) => Promise<PermissionState>;
};

export async function chooseBackupDirectory(): Promise<string> {
  const picker = (window as unknown as { showDirectoryPicker: (o?: unknown) => Promise<DirHandle> }).showDirectoryPicker;
  const handle = await picker({ mode: "readwrite", id: "ak-plan-backup" });
  await kvSet("backupDir", handle);
  return handle.name;
}

export async function getBackupDirectory(): Promise<DirHandle | null> {
  return kvGet<DirHandle | null>("backupDir", null);
}

export async function clearBackupDirectory() {
  await db.kv.delete("backupDir");
}

export async function ensureDirPermission(dir: DirHandle, interactive: boolean): Promise<boolean> {
  if (!dir.queryPermission) return true;
  if ((await dir.queryPermission({ mode: "readwrite" })) === "granted") return true;
  if (!interactive || !dir.requestPermission) return false;
  return (await dir.requestPermission({ mode: "readwrite" })) === "granted";
}

export async function writeFileToDirectory(dir: FileSystemDirectoryHandle, name: string, bytes: Uint8Array) {
  const fh = await dir.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(bytes as unknown as FileSystemWriteChunkType);
  await w.close();
}

export function backupFileName(rec: Pick<BackupRecord, "at" | "kind">): string {
  const d = rec.at.replace(/[:]/g, "-").slice(0, 19);
  return `AK-Technik-Plan_${rec.kind}_${d}.akbackup`;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}
