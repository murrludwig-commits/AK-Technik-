import { useNavigate, Link } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { Box, Copy, Plus, Sparkles, Star, Trash2, Upload } from "lucide-react";
import { db, nowIso, uid } from "../../lib/db";
import { createFloorplan } from "../../lib/floorplan";
import { logHistory } from "../../lib/history";
import { formatDateTime } from "../../lib/dates";
import { pickFiles, readImportBytes } from "../../lib/download";
import { importData, parseBackupBytes } from "../../lib/backup";
import { toast, toastError } from "../../lib/toast";
import { EmptyState, PageHeader, cx } from "../../components/ui";
import { PlanPreview } from "./PlanPreview";

export default function FloorplanList() {
  const navigate = useNavigate();
  const plans = useLiveQuery(() => db.floorplans.filter((p) => !p.deletedAt).toArray(), [], []);
  const sorted = [...plans].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const importProject = async () => {
    const [f] = await pickFiles(".akplan,.akbackup,.zip");
    if (!f) return;
    try {
      const { data } = await parseBackupBytes(await readImportBytes(f));
      const n = await importData(data);
      toast(`Projektdatei importiert (${n} Einträge)`, "success");
    } catch (e) {
      toastError(e, "Import fehlgeschlagen");
    }
  };

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Grundriss- & 3D-Planer"
        subtitle="Räume planen, Technik platzieren, in 3D begehen – mit KI-Analyse von Fotos und PDFs"
        icon={<Box size={22} />}
        actions={
          <>
            <button className="btn-secondary" onClick={importProject}>
              <Upload size={16} /> Projektdatei öffnen
            </button>
            <button className="btn-secondary" onClick={async () => { const p = await createFloorplan({ name: "KI-Grundriss", walls: [] }); navigate(`/grundrisse/${p.id}?ki=1`); }}>
              <Sparkles size={16} /> Aus Fotos/PDF (KI)
            </button>
            <button className="btn-primary" onClick={async () => { const p = await createFloorplan(); navigate(`/grundrisse/${p.id}`); }}>
              <Plus size={16} /> Neuer Grundriss
            </button>
          </>
        }
      />
      {sorted.length === 0 ? (
        <EmptyState
          icon={<Box size={36} />}
          title="Noch keine Grundrisse"
          text="Lege einen leeren Raum an oder lade Fotos, Skizzen oder PDF-Pläne hoch und lass die KI einen Grundriss erstellen."
          action={<button className="btn-primary" onClick={async () => { const p = await createFloorplan(); navigate(`/grundrisse/${p.id}`); }}><Plus size={16} /> Grundriss anlegen</button>}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {sorted.map((p) => (
            <div key={p.id} className="card overflow-hidden">
              <Link to={`/grundrisse/${p.id}`} className="block aspect-[4/3] bg-slate-100 p-3 dark:bg-navy-950">
                <PlanPreview plan={p} />
              </Link>
              <div className="flex items-center gap-1 p-3">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{p.name}</div>
                  <div className="text-xs text-slate-500">
                    {p.objects.length} Objekte · {formatDateTime(p.updatedAt)}
                  </div>
                </div>
                <button className={cx("icon-btn size-8", p.favorite && "text-amber-500")} onClick={() => db.floorplans.update(p.id, { favorite: !p.favorite })} title="Favorit">
                  <Star size={15} className={p.favorite ? "fill-amber-400" : ""} />
                </button>
                <button
                  className="icon-btn size-8"
                  title="Duplizieren"
                  onClick={async () => {
                    const c = { ...p, id: uid(), name: p.name + " (Kopie)", favorite: false, createdAt: nowIso(), updatedAt: nowIso() };
                    await db.floorplans.add(c);
                    await logHistory({ entity: "floorplan", entityId: c.id, action: "create", label: `Grundriss dupliziert: ${c.name}`, source: "user" });
                  }}
                >
                  <Copy size={15} />
                </button>
                <button
                  className="icon-btn size-8 text-red-600"
                  title="Löschen"
                  onClick={async () => {
                    await db.floorplans.update(p.id, { deletedAt: nowIso() });
                    await logHistory({ entity: "floorplan", entityId: p.id, action: "delete", label: `Grundriss gelöscht: ${p.name}`, source: "user", before: p, important: true });
                    toast("In den Papierkorb verschoben", "success");
                  }}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
