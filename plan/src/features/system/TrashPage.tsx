import { useLiveQuery } from "dexie-react-hooks";
import { Box, CalendarDays, FileText, PenTool, RotateCcw, Trash2 } from "lucide-react";
import { db, nowIso } from "../../lib/db";
import { formatDateTime } from "../../lib/dates";
import { logHistory } from "../../lib/history";
import { preChangeBackup } from "../../lib/backup";
import { toast } from "../../lib/toast";
import { EmptyState, PageHeader, useConfirm } from "../../components/ui";

type Kind = "events" | "posters" | "floorplans" | "files";
const META: Record<Kind, { label: string; icon: React.ReactNode; entity: "event" | "poster" | "floorplan" | "file" }> = {
  events: { label: "Veranstaltung", icon: <CalendarDays size={16} />, entity: "event" },
  posters: { label: "Plakat", icon: <PenTool size={16} />, entity: "poster" },
  floorplans: { label: "Grundriss", icon: <Box size={16} />, entity: "floorplan" },
  files: { label: "Datei", icon: <FileText size={16} />, entity: "file" },
};

export default function TrashPage() {
  const confirm = useConfirm();
  const items = useLiveQuery(async () => {
    const out: { kind: Kind; id: string; name: string; deletedAt: string }[] = [];
    for (const k of Object.keys(META) as Kind[]) {
      const rows = (await db.table(k).filter((r: { deletedAt?: string }) => !!r.deletedAt).toArray()) as { id: string; name: string; deletedAt: string }[];
      out.push(...rows.map((r) => ({ kind: k, id: r.id, name: r.name, deletedAt: r.deletedAt })));
    }
    return out.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  }, [], []);

  const restore = async (kind: Kind, id: string, name: string) => {
    const before = await db.table(kind).get(id);
    await db.table(kind).update(id, { deletedAt: undefined, updatedAt: nowIso() });
    await logHistory({ entity: META[kind].entity, entityId: id, action: "restore", label: `Aus Papierkorb wiederhergestellt: ${name}`, source: "user", before });
    toast(`„${name}“ wiederhergestellt`, "success");
  };

  const purge = async (kind: Kind, id: string, name: string) => {
    const ok = await confirm({ title: "Endgültig löschen?", text: `„${name}“ wird endgültig entfernt. Wiederherstellung ist danach nur noch aus einem Backup möglich.`, confirmLabel: "Endgültig löschen", danger: true });
    if (!ok) return;
    await preChangeBackup("Endgültiges Löschen");
    await db.table(kind).delete(id);
    if (kind === "files") await db.fileVersions.where("fileId").equals(id).delete();
    await logHistory({ entity: META[kind].entity, entityId: id, action: "delete", label: `Endgültig gelöscht: ${name}`, source: "user", important: true });
  };

  const emptyAll = async () => {
    const ok = await confirm({ title: "Papierkorb leeren?", text: `${items.length} Einträge werden endgültig gelöscht. Vorher wird automatisch ein Backup erstellt.`, confirmLabel: "Leeren", danger: true });
    if (!ok) return;
    await preChangeBackup("Papierkorb leeren");
    for (const it of items) {
      await db.table(it.kind).delete(it.id);
      if (it.kind === "files") await db.fileVersions.where("fileId").equals(it.id).delete();
    }
    await logHistory({ entity: "backup", entityId: "trash", action: "delete", label: `Papierkorb geleert (${items.length})`, source: "user", important: true });
  };

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Papierkorb"
        subtitle="Gelöschte Projekte wiederherstellen"
        icon={<Trash2 size={22} />}
        actions={items.length > 0 && <button className="btn-danger" onClick={emptyAll}>Papierkorb leeren</button>}
      />
      {items.length === 0 ? (
        <EmptyState icon={<Trash2 size={36} />} title="Der Papierkorb ist leer" />
      ) : (
        <div className="card divide-y divide-slate-100 dark:divide-white/5">
          {items.map((it) => (
            <div key={it.kind + it.id} className="flex items-center gap-3 px-4 py-3">
              <span className="text-brand-600 dark:text-brand-300">{META[it.kind].icon}</span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{it.name}</div>
                <div className="text-xs text-slate-500">
                  {META[it.kind].label} · gelöscht {formatDateTime(it.deletedAt)}
                </div>
              </div>
              <button className="btn-secondary" onClick={() => restore(it.kind, it.id, it.name)}>
                <RotateCcw size={15} /> Wiederherstellen
              </button>
              <button className="icon-btn text-red-600" onClick={() => purge(it.kind, it.id, it.name)} title="Endgültig löschen">
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
