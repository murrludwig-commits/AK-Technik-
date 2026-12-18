import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { Copy, PenTool, Plus, Star, Trash2 } from "lucide-react";
import { db, nowIso, uid } from "../../lib/db";
import { FORMATS, createPoster } from "../../lib/poster";
import { logHistory } from "../../lib/history";
import { formatDateTime } from "../../lib/dates";
import { toast } from "../../lib/toast";
import { EmptyState, Field, Modal, PageHeader, cx } from "../../components/ui";
import { PosterSVG } from "./PosterRender";

export default function PosterList() {
  const navigate = useNavigate();
  const posters = useLiveQuery(() => db.posters.filter((p) => !p.deletedAt).toArray(), [], []);
  const events = useLiveQuery(() => db.events.filter((e) => !e.deletedAt && !e.archived).toArray(), [], []);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("Neues Plakat");
  const [formatId, setFormatId] = useState("A3");
  const [landscape, setLandscape] = useState(false);
  const [cw, setCw] = useState(500);
  const [ch, setCh] = useState(700);
  const [eventId, setEventId] = useState("");

  const create = async () => {
    const f = FORMATS.find((x) => x.id === formatId)!;
    let w = formatId === "custom" ? cw : f.w;
    let h = formatId === "custom" ? ch : f.h;
    if (landscape !== w > h) [w, h] = [h, w];
    const ev = events.find((e) => e.id === eventId);
    const p = await createPoster({ name: name || ev?.name || "Plakat", formatId, width: w, height: h, eventId: eventId || undefined, bleed: f.digital ? 0 : 3 });
    navigate(`/plakate/${p.id}${eventId ? "?ki=1" : ""}`);
  };

  const sorted = [...posters].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Plakatdesigner"
        subtitle="Plakate für Druck und Bildschirm – mit KI-Unterstützung"
        icon={<PenTool size={22} />}
        actions={
          <button className="btn-primary" onClick={() => setOpen(true)}>
            <Plus size={16} /> Neues Plakat
          </button>
        }
      />
      {sorted.length === 0 ? (
        <EmptyState
          icon={<PenTool size={36} />}
          title="Noch keine Plakate"
          text="Starte mit einem leeren Format, einer Vorlage oder lass die KI ein Plakat aus einer Veranstaltung entwerfen."
          action={<button className="btn-primary" onClick={() => setOpen(true)}><Plus size={16} /> Plakat anlegen</button>}
        />
      ) : (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
          {sorted.map((p) => (
            <div key={p.id} className="card group overflow-hidden">
              <Link to={`/plakate/${p.id}`} className="checker flex aspect-[3/4] items-center justify-center bg-slate-100 p-4 dark:bg-navy-950">
                <div className="h-full w-full" style={{ aspectRatio: `${p.width}/${p.height}`, maxHeight: "100%" }}>
                  <PosterSVG poster={p} />
                </div>
              </Link>
              <div className="flex items-center gap-1 p-3">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{p.name}</div>
                  <div className="text-xs text-slate-500">{formatDateTime(p.updatedAt)}</div>
                </div>
                <button className={cx("icon-btn size-8", p.favorite && "text-amber-500")} onClick={() => db.posters.update(p.id, { favorite: !p.favorite })} title="Favorit">
                  <Star size={15} className={p.favorite ? "fill-amber-400" : ""} />
                </button>
                <button
                  className="icon-btn size-8"
                  title="Duplizieren"
                  onClick={async () => {
                    const copy = { ...p, id: uid(), name: p.name + " (Kopie)", favorite: false, createdAt: nowIso(), updatedAt: nowIso() };
                    await db.posters.add(copy);
                    await logHistory({ entity: "poster", entityId: copy.id, action: "create", label: `Plakat dupliziert: ${copy.name}`, source: "user" });
                    toast("Plakat dupliziert", "success");
                  }}
                >
                  <Copy size={15} />
                </button>
                <button
                  className="icon-btn size-8 text-red-600"
                  title="Löschen"
                  onClick={async () => {
                    await db.posters.update(p.id, { deletedAt: nowIso() });
                    await logHistory({ entity: "poster", entityId: p.id, action: "delete", label: `Plakat gelöscht: ${p.name}`, source: "user", before: p, important: true });
                    toast("In den Papierkorb verschoben", "success", { label: "Papierkorb", run: () => navigate("/papierkorb") });
                  }}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Neues Plakat"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setOpen(false)}>Abbrechen</button>
            <button className="btn-primary" onClick={create}>Erstellen</button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Name">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Format">
            <select className="input" value={formatId} onChange={(e) => setFormatId(e.target.value)}>
              <optgroup label="Druck">
                {FORMATS.filter((f) => !f.digital).map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
              </optgroup>
              <optgroup label="Digital / Bildschirm">
                {FORMATS.filter((f) => f.digital).map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
              </optgroup>
            </select>
          </Field>
          {formatId === "custom" && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Breite (mm)"><input type="number" className="input" value={cw} min={20} onChange={(e) => setCw(+e.target.value)} /></Field>
              <Field label="Höhe (mm)"><input type="number" className="input" value={ch} min={20} onChange={(e) => setCh(+e.target.value)} /></Field>
            </div>
          )}
          <Field label="Ausrichtung">
            <select className="input" value={landscape ? "q" : "h"} onChange={(e) => setLandscape(e.target.value === "q")}>
              <option value="h">Hochformat</option>
              <option value="q">Querformat</option>
            </select>
          </Field>
          <Field label="Veranstaltung verknüpfen (optional)" hint="Die KI und die Vorlagen übernehmen dann Name, Datum, Ort und Beschreibung.">
            <select className="input" value={eventId} onChange={(e) => { setEventId(e.target.value); const ev = events.find((x) => x.id === e.target.value); if (ev) setName(`Plakat – ${ev.name}`); }}>
              <option value="">Keine</option>
              {events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          </Field>
        </div>
      </Modal>
    </div>
  );
}
