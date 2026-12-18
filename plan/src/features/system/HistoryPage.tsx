import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Bot, History, RotateCcw, User } from "lucide-react";
import { db } from "../../lib/db";
import { formatDateTime } from "../../lib/dates";
import { undoHistory } from "../../lib/history";
import { toast, toastError } from "../../lib/toast";
import { EmptyState, PageHeader, Segmented, cx } from "../../components/ui";

const ENTITY_LABEL: Record<string, string> = {
  event: "Veranstaltung",
  poster: "Plakat",
  floorplan: "Grundriss",
  file: "Datei",
  folder: "Ordner",
  category: "Kategorie",
  settings: "Einstellungen",
  backup: "Backup",
};

export default function HistoryPage() {
  const [filter, setFilter] = useState<"all" | "ai" | "important">("all");
  const list = useLiveQuery(() => db.history.orderBy("at").reverse().limit(500).toArray(), [], []);
  const shown = list.filter((h) => (filter === "ai" ? h.source === "ai" : filter === "important" ? h.important : true));

  const undo = async (id: string) => {
    try {
      const label = await undoHistory(id);
      toast(`Rückgängig gemacht: ${label}`, "success");
    } catch (e) {
      toastError(e, "Rückgängig nicht möglich");
    }
  };

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Verlauf"
        subtitle="Alle wichtigen Änderungen – nachvollziehbar und rückgängig machbar"
        icon={<History size={22} />}
        actions={
          <Segmented
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "Alle" },
              { value: "ai", label: "Von der KI" },
              { value: "important", label: "Wichtig" },
            ]}
          />
        }
      />
      {shown.length === 0 ? (
        <EmptyState icon={<History size={36} />} title="Noch keine Einträge" />
      ) : (
        <div className="card divide-y divide-slate-100 dark:divide-white/5">
          {shown.map((h) => (
            <div key={h.id} className={cx("flex items-center gap-3 px-4 py-3", h.undone && "opacity-50")}>
              <span className={cx("flex size-8 shrink-0 items-center justify-center rounded-full", h.source === "ai" ? "bg-brand-100 text-brand-700 dark:bg-brand-500/20 dark:text-brand-200" : "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300")}>
                {h.source === "ai" ? <Bot size={16} /> : <User size={16} />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{h.label}</div>
                <div className="text-xs text-slate-500">
                  {formatDateTime(h.at)} · {ENTITY_LABEL[h.entity] ?? h.entity}
                  {h.source === "ai" && " · durch KI"}
                  {h.important && " · wichtig"}
                  {h.undone && " · rückgängig gemacht"}
                </div>
              </div>
              {!h.undone && ["create", "update", "delete", "archive", "unarchive"].includes(h.action) && ["event", "poster", "floorplan", "file"].includes(h.entity) && (
                <button className="btn-ghost" onClick={() => undo(h.id)}>
                  <RotateCcw size={15} /> Rückgängig
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
