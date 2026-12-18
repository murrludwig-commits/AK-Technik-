import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import {
  CheckCircle2,
  DatabaseBackup,
  Download,
  FolderInput,
  HardDrive,
  Lock,
  RotateCcw,
  Share2,
  ShieldCheck,
  Trash2,
  Upload,
  Usb,
  XCircle,
} from "lucide-react";
import { db, storageEstimate } from "../../lib/db";
import {
  backupFileName,
  buildBackupBytes,
  chooseBackupDirectory,
  clearBackupDirectory,
  collectAllData,
  createBackup,
  directoryPickerSupported,
  ensureDirPermission,
  formatBytes,
  getBackupDirectory,
  getBackupMeta,
  importData,
  parseBackupBytes,
  readHeader,
  restoreAll,
  restoreItem,
  verifyAllBackups,
  verifyBackupBytes,
  writeFileToDirectory,
  type BackupData,
  type BackupHeader,
  type BackupMeta,
} from "../../lib/backup";
import { canShareFiles, downloadBlob, isAppleDevice, pickFiles, readImportBytes, shareBlob } from "../../lib/download";
import { formatDateTime, relativeTime } from "../../lib/dates";
import { useSettings } from "../../lib/settings";
import { toast, toastError } from "../../lib/toast";
import type { BackupRecord } from "../../lib/types";
import { Field, Modal, NotAvailable, Notice, PageHeader, Segmented, Spinner, cx, useConfirm } from "../../components/ui";

const KIND_LABEL: Record<string, string> = { daily: "Täglich", weekly: "Wöchentlich", manual: "Manuell", "pre-change": "Vor Änderung", close: "Beim Schließen", export: "Export" };

export default function BackupPage() {
  const { settings } = useSettings();
  const confirm = useConfirm();
  const backups = useLiveQuery(() => db.backups.orderBy("at").reverse().toArray(), [], []);
  const [meta, setMeta] = useState<BackupMeta>({});
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [dirName, setDirName] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [restoreSrc, setRestoreSrc] = useState<{ bytes: Uint8Array; label: string } | null>(null);

  const refresh = async () => {
    setMeta(await getBackupMeta());
    setUsage(await storageEstimate());
    setPersisted((await navigator.storage?.persisted?.()) ?? null);
    setDirName((await getBackupDirectory())?.name ?? null);
  };
  useEffect(() => {
    void refresh();
  }, [backups.length]);

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      toastError(e, label);
    } finally {
      setBusy(null);
      void refresh();
    }
  };

  const fullExport = async (): Promise<{ name: string; blob: Blob }> => {
    const pw = settings.backup.encrypt ? await confirm({ title: "Passwort für die Exportdatei", text: "Die Datei wird verschlüsselt. Ohne dieses Passwort kann sie nicht wiederhergestellt werden.", input: { label: "Passwort", type: "password" }, confirmLabel: "Verschlüsseln" }) : null;
    if (settings.backup.encrypt && typeof pw !== "string") throw new Error("Abgebrochen.");
    const { bytes, header } = await buildBackupBytes(await collectAllData(), { kind: "export", label: "Vollständiger Export", password: typeof pw === "string" ? pw : undefined });
    return { name: backupFileName({ at: header.createdAt, kind: "manual" }), blob: new Blob([bytes as BlobPart], { type: "application/octet-stream" }) };
  };

  const last = backups.find((b) => b.kind !== "pre-change");
  const lastAge = last ? Date.now() - Date.parse(last.at) : Infinity;
  const healthy = lastAge < 2 * 86400_000 && !meta.lastError && !backups.some((b) => b.verified === "corrupt");

  return (
    <div className="animate-fade-in space-y-5">
      <PageHeader
        title="Backup & Datentransfer"
        subtitle="Sicherungen bleiben auf deinem Gerät oder auf einem Speicher deiner Wahl – ohne Cloud"
        icon={<DatabaseBackup size={22} />}
        actions={
          <>
            <button className="btn-secondary" disabled={!!busy} onClick={() => run("Prüfung", async () => { const r = await verifyAllBackups(); toast(`${r.ok} in Ordnung, ${r.corrupt} beschädigt`, r.corrupt ? "error" : "success"); })}>
              <ShieldCheck size={16} /> Alle prüfen
            </button>
            <button className="btn-primary" disabled={!!busy} onClick={() => run("Backup", async () => { await createBackup("manual", "Manuelle Sicherung"); })}>
              {busy === "Backup" ? <Spinner label="Sichert…" /> : <><DatabaseBackup size={16} /> Jetzt sichern</>}
            </button>
          </>
        }
      />

      {/* Status */}
      <div className="grid gap-4 md:grid-cols-3">
        <div className={cx("card p-5", healthy ? "border-emerald-300 dark:border-emerald-500/30" : "border-amber-300 dark:border-amber-500/30")}>
          <div className="flex items-center gap-2 font-semibold">
            {healthy ? <CheckCircle2 className="text-emerald-500" size={20} /> : <XCircle className="text-amber-500" size={20} />}
            {healthy ? "Backups in Ordnung" : "Backup prüfen"}
          </div>
          <dl className="mt-3 space-y-1 text-sm text-slate-600 dark:text-slate-300">
            <div>Letzte Sicherung: {last ? relativeTime(last.at) : "noch keine"}</div>
            <div>Täglich: {meta.lastDaily ? formatDateTime(meta.lastDaily) : "–"}</div>
            <div>Wöchentlich: {meta.lastWeekly ? formatDateTime(meta.lastWeekly) : "–"}</div>
            {meta.lastExternal && <div>Externer Ordner: {formatDateTime(meta.lastExternal)}</div>}
            {meta.lastError && <div className="text-red-600">Letzter Fehler: {meta.lastError}</div>}
          </dl>
        </div>
        <div className="card p-5">
          <div className="flex items-center gap-2 font-semibold"><HardDrive size={20} className="text-brand-500" /> Gerätespeicher</div>
          <dl className="mt-3 space-y-1 text-sm text-slate-600 dark:text-slate-300">
            {usage ? <div>Belegt: {formatBytes(usage.usage)} von ca. {formatBytes(usage.quota)}</div> : <div>Speicherbelegung nicht ermittelbar</div>}
            <div>{backups.length} interne Sicherungen ({formatBytes(backups.reduce((n, b) => n + b.size, 0))})</div>
            <div>
              Dauerhafter Speicher: {persisted === null ? "unbekannt" : persisted ? "aktiv ✓" : "nicht garantiert"}
              {persisted === false && <span className="block text-xs text-amber-600">Tipp: App zum Home-Bildschirm hinzufügen bzw. installieren, damit der Browser die Daten nicht automatisch löscht. Externe Sicherungen sind zusätzlich empfehlenswert.</span>}
            </div>
          </dl>
        </div>
        <div className="card p-5">
          <div className="flex items-center gap-2 font-semibold"><Lock size={20} className="text-brand-500" /> Einstellungen</div>
          <dl className="mt-3 space-y-1 text-sm text-slate-600 dark:text-slate-300">
            <div>Täglich: {settings.backup.daily ? "an" : "aus"} · Wöchentlich: {settings.backup.weekly ? "an" : "aus"}</div>
            <div>Vor wichtigen Änderungen: {settings.backup.beforeChanges ? "an" : "aus"}</div>
            <div>Beim Schließen: {settings.backup.onClose ? "an (soweit möglich)" : "aus"}</div>
            <div>Verschlüsselung: {settings.backup.encrypt ? "an (AES-256)" : "aus"}</div>
            <div>Aufbewahren: {settings.backup.keep} automatische</div>
          </dl>
          <Link to="/einstellungen#backup" className="mt-2 inline-block text-sm font-medium text-brand-600">Ändern →</Link>
        </div>
      </div>

      {/* Speicherorte */}
      <div className="card p-5">
        <h2 className="panel-title mb-3">Speicherorte</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2 rounded-xl border border-slate-200 p-4 dark:border-white/10">
            <div className="flex items-center gap-2 font-medium"><Usb size={18} /> USB-Stick, externe Festplatte, SD-Karte, eigener Ordner</div>
            {directoryPickerSupported() ? (
              <>
                <p className="text-sm text-slate-500">Wähle einen Ordner. Jede automatische und manuelle Sicherung wird zusätzlich dorthin geschrieben.</p>
                {dirName ? <p className="text-sm">Aktuell: <strong>{dirName}</strong></p> : <p className="text-sm text-slate-500">Kein Ordner gewählt.</p>}
                <div className="flex flex-wrap gap-2">
                  <button className="btn-secondary" onClick={() => run("Ordner", async () => { const n = await chooseBackupDirectory(); toast(`Backup-Ordner: ${n}`, "success"); })}><FolderInput size={16} /> Ordner wählen</button>
                  {dirName && (
                    <>
                      <button
                        className="btn-secondary"
                        onClick={() =>
                          run("Externe Sicherung", async () => {
                            const dir = await getBackupDirectory();
                            if (!dir || !(await ensureDirPermission(dir, true))) throw new Error("Kein Zugriff auf den Ordner (Speicher eingesteckt?).");
                            const rec = await createBackup("manual", "Manuelle Sicherung (extern)");
                            await writeFileToDirectory(dir, backupFileName(rec), new Uint8Array(await rec.data.arrayBuffer()));
                            toast(`In „${dir.name}“ gesichert`, "success");
                          })
                        }
                      >
                        <DatabaseBackup size={16} /> Jetzt dorthin sichern
                      </button>
                      <button className="btn-ghost" onClick={() => run("Ordner", async () => { await clearBackupDirectory(); })}>Entfernen</button>
                    </>
                  )}
                </div>
              </>
            ) : (
              <>
                <p className="text-sm text-slate-500">
                  Dieser Browser erlaubt keinen direkten Ordnerzugriff{isAppleDevice() ? " (iPad/Safari)" : ""}. Speichere die Sicherung stattdessen als Datei:
                  {isAppleDevice() ? " Über „Teilen“ → „In Dateien sichern“ kannst du USB-Stick, SD-Karte oder externe Festplatte wählen." : " Der Download lässt sich auf jeden Datenträger kopieren."}
                </p>
              </>
            )}
          </div>
          <div className="space-y-2 rounded-xl border border-slate-200 p-4 dark:border-white/10">
            <div className="flex items-center gap-2 font-medium"><Share2 size={18} /> Datentransfer</div>
            <p className="text-sm text-slate-500">Komplette App-Daten als eine Datei exportieren – zum Umzug auf ein anderes Gerät oder als zusätzliche Sicherung.</p>
            <div className="flex flex-wrap gap-2">
              <button className="btn-secondary" onClick={() => run("Export", async () => { const r = await fullExport(); downloadBlob(r.name, r.blob); })}><Download size={16} /> Herunterladen / USB</button>
              {canShareFiles() && (
                <button className="btn-secondary" onClick={() => run("Teilen", async () => { const r = await fullExport(); await shareBlob(r.name, r.blob, "AK Technik Plan – Sicherung"); })}>
                  <Share2 size={16} /> {isAppleDevice() ? "AirDrop / Teilen" : "Teilen"}
                </button>
              )}
              <button className="btn-secondary" onClick={async () => { const [f] = await pickFiles(".akbackup,.akplan,.zip,application/octet-stream"); if (f) setRestoreSrc({ bytes: await readImportBytes(f), label: f.name }); }}>
                <Upload size={16} /> Datei importieren
              </button>
            </div>
            {!isAppleDevice() && <p className="text-xs text-slate-500">AirDrop gibt es nur auf Apple-Geräten. Unter Windows: Datei auf USB-Stick kopieren, per Netzwerkfreigabe oder „In der Nähe teilen“ übertragen.</p>}
            <NotAvailable feature="Direkte Übertragung im lokalen WLAN" reason="Eine reine Browser-App kann keine Verbindung zu einem anderen Gerät im WLAN aufbauen. Bitte Exportdatei verwenden (z. B. über eine Netzwerkfreigabe)." />
          </div>
        </div>
      </div>

      {/* Liste */}
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-white/10">
          <h2 className="panel-title">Interne Sicherungen</h2>
          <span className="text-xs text-slate-500">Automatisch geprüft per SHA-256-Prüfsumme</span>
        </div>
        {backups.length === 0 ? (
          <p className="p-5 text-sm text-slate-500">Noch keine Sicherungen. Die erste automatische Sicherung entsteht, sobald Daten vorhanden sind.</p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-white/5">
            {backups.map((b) => (
              <BackupRow key={b.id} b={b} onRestore={async () => setRestoreSrc({ bytes: new Uint8Array(await b.data.arrayBuffer()), label: `${KIND_LABEL[b.kind]} vom ${formatDateTime(b.at)}` })} />
            ))}
          </div>
        )}
      </div>

      {restoreSrc && <RestoreDialog src={restoreSrc} onClose={() => setRestoreSrc(null)} />}
    </div>
  );
}

function BackupRow({ b, onRestore }: { b: BackupRecord; onRestore: () => void }) {
  const confirm = useConfirm();
  return (
    <div className="flex flex-wrap items-center gap-3 px-5 py-3">
      <span className={cx("size-2.5 rounded-full", b.verified === "ok" ? "bg-emerald-500" : b.verified === "corrupt" ? "bg-red-500" : "bg-slate-300")} title={b.verified === "ok" ? "Geprüft" : b.verified === "corrupt" ? "Beschädigt" : "Ungeprüft"} />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{b.label}</div>
        <div className="text-xs text-slate-500">
          {formatDateTime(b.at)} · {KIND_LABEL[b.kind]} · {formatBytes(b.size)}
          {b.encrypted && " · verschlüsselt"}
          {b.verified === "corrupt" && <span className="font-semibold text-red-600"> · BESCHÄDIGT</span>}
        </div>
      </div>
      <button className="btn-ghost min-h-8" onClick={async () => { const v = await verifyBackupBytes(new Uint8Array(await b.data.arrayBuffer())); await db.backups.update(b.id, { verified: v.ok ? "ok" : "corrupt", verifiedAt: new Date().toISOString() }); toast(v.ok ? "Sicherung ist in Ordnung" : `Beschädigt: ${v.reason}`, v.ok ? "success" : "error"); }}>
        <ShieldCheck size={15} /> Prüfen
      </button>
      <button className="btn-ghost min-h-8" onClick={() => downloadBlob(backupFileName(b), b.data)}><Download size={15} /></button>
      {canShareFiles() && <button className="btn-ghost min-h-8" onClick={() => shareBlob(backupFileName(b), b.data).catch((e) => toastError(e))}><Share2 size={15} /></button>}
      <button className="btn-secondary min-h-8" onClick={onRestore} disabled={b.verified === "corrupt"}><RotateCcw size={15} /> Wiederherstellen</button>
      <button className="icon-btn size-8 text-red-600" onClick={async () => { if (await confirm({ title: "Sicherung löschen?", confirmLabel: "Löschen", danger: true })) await db.backups.delete(b.id); }}><Trash2 size={15} /></button>
    </div>
  );
}

type ItemTable = "events" | "files" | "posters" | "floorplans";
const TABLE_LABEL: Record<ItemTable, string> = { events: "Veranstaltungen", files: "Dokumente & Dateien", posters: "Plakate", floorplans: "Grundrisse" };

function RestoreDialog({ src, onClose }: { src: { bytes: Uint8Array; label: string }; onClose: () => void }) {
  const confirm = useConfirm();
  const [header, setHeader] = useState<BackupHeader | null>(null);
  const [password, setPassword] = useState("");
  const [data, setData] = useState<BackupData | null>(null);
  const [error, setError] = useState("");
  const [table, setTable] = useState<ItemTable>("events");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try {
      const h = readHeader(src.bytes).header;
      setHeader(h);
      if (!h.encrypted) void open("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  const open = async (pw: string) => {
    setBusy(true);
    setError("");
    try {
      const r = await parseBackupBytes(src.bytes, pw || undefined);
      setData(r.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const items = useMemo(() => ((data?.[table] ?? []) as { id: string; name: string; updatedAt?: string; deletedAt?: string }[]).filter((r) => !q || r.name?.toLowerCase().includes(q.toLowerCase())), [data, table, q]);

  const full = async () => {
    const ok = await confirm({ title: "Komplette App wiederherstellen?", text: "Alle aktuellen Daten werden durch den Stand der Sicherung ersetzt. Vorher wird automatisch eine Sicherung des aktuellen Stands angelegt.", confirmLabel: "Wiederherstellen", danger: true });
    if (!ok || !data) return;
    setBusy(true);
    try {
      await restoreAll(data);
      toast("App wurde wiederhergestellt", "success");
      onClose();
    } catch (e) {
      toastError(e, "Wiederherstellung");
    } finally {
      setBusy(false);
    }
  };

  const merge = async () => {
    if (!data) return;
    const ok = await confirm({ title: "Importieren?", text: "Inhalte der Datei werden hinzugefügt. Einträge mit gleicher Kennung werden durch die Version aus der Datei ersetzt.", confirmLabel: "Importieren" });
    if (!ok) return;
    const n = await importData(data);
    toast(`${n} Einträge importiert`, "success");
    onClose();
  };

  return (
    <Modal open onClose={onClose} title={`Wiederherstellen: ${src.label}`} wide>
      {error && <Notice kind="warning" className="mb-3">{error}</Notice>}
      {header && (
        <p className="mb-3 text-sm text-slate-600 dark:text-slate-300">
          Erstellt {formatDateTime(header.createdAt)} · {header.label} · {Object.entries(header.counts).filter(([k]) => k in TABLE_LABEL).map(([k, v]) => `${v} ${TABLE_LABEL[k as ItemTable]}`).join(", ")}
          {header.encrypted && " · verschlüsselt"}
        </p>
      )}
      {header?.encrypted && !data && (
        <div className="flex items-end gap-2">
          <Field label="Passwort der Sicherung" className="flex-1"><input type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === "Enter" && open(password)} /></Field>
          <button className="btn-primary" disabled={busy || !password} onClick={() => open(password)}>Entschlüsseln</button>
        </div>
      )}
      {busy && <Spinner label="Wird gelesen…" />}
      {data && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {header?.kind === "export" && Object.keys(data).length <= 3 ? null : (
              <button className="btn-danger" onClick={full} disabled={busy}><RotateCcw size={16} /> Komplette App wiederherstellen</button>
            )}
            <button className="btn-secondary" onClick={merge}><Upload size={16} /> Alles hinzufügen (zusammenführen)</button>
          </div>
          <div className="border-t border-slate-200 pt-4 dark:border-white/10">
            <div className="label">Einzelne Einträge wiederherstellen (auch gelöschte oder ältere Versionen)</div>
            <div className="mb-3 flex flex-wrap gap-2">
              <Segmented size="sm" value={table} onChange={setTable} options={(Object.keys(TABLE_LABEL) as ItemTable[]).map((t) => ({ value: t, label: `${TABLE_LABEL[t]} (${data[t]?.length ?? 0})` }))} />
              <input className="input w-48" placeholder="Filtern…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 dark:divide-white/5 dark:border-white/10">
              {items.map((r) => (
                <div key={r.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                  <span className="flex-1 truncate">{r.name}{r.deletedAt && <span className="ml-2 text-xs text-slate-500">(war im Papierkorb)</span>}</span>
                  {r.updatedAt && <span className="text-xs text-slate-500">{formatDateTime(r.updatedAt)}</span>}
                  <button className="btn-secondary min-h-8" onClick={async () => { try { const n = await restoreItem(data, table, r.id); toast(`„${n}“ wiederhergestellt`, "success"); } catch (e) { toastError(e); } }}><RotateCcw size={14} /> Zurückholen</button>
                </div>
              ))}
              {items.length === 0 && <p className="p-3 text-sm text-slate-500">Keine Einträge.</p>}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
