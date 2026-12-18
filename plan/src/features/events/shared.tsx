import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import { Link } from "react-router-dom";
import { CalendarDays, Clock, MapPin, Plus, Star, Trash2 } from "lucide-react";
import { db, uid } from "../../lib/db";
import { PHASE_LABEL, PHASES, type Category, type EventItem, type Phase } from "../../lib/types";
import { formatDate, nextOccurrence } from "../../lib/dates";
import { Field, Modal, Notice, cx, useOnline } from "../../components/ui";
import { toastError } from "../../lib/toast";
import { inArtifact } from "../../lib/platform";

export const PHASE_COLOR: Record<Phase, string> = {
  vorbereitung: "bg-slate-100 text-slate-700 dark:bg-slate-500/20 dark:text-slate-200",
  planung: "bg-navy-100 text-navy-700 dark:bg-navy-500/25 dark:text-navy-100",
  aufbau: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200",
  durchfuehrung: "bg-brand-100 text-brand-800 dark:bg-brand-500/25 dark:text-brand-100",
  abbau: "bg-orange-100 text-orange-800 dark:bg-orange-500/20 dark:text-orange-200",
  nachbereitung: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200",
};

export function PhaseBadge({ phase }: { phase: Phase }) {
  return <span className={cx("chip", PHASE_COLOR[phase])}>{PHASE_LABEL[phase]}</span>;
}

export function PhaseStepper({ value, onChange }: { value: Phase; onChange: (p: Phase) => void }) {
  const idx = PHASES.indexOf(value);
  return (
    <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
      {PHASES.map((p, i) => (
        <button
          key={p}
          type="button"
          onClick={() => onChange(p)}
          className={cx(
            "rounded-xl border px-2 py-2 text-xs font-medium transition",
            i < idx && "border-brand-200 bg-brand-50 text-brand-700 dark:border-brand-500/20 dark:bg-brand-500/10 dark:text-brand-200",
            i === idx && "border-transparent bg-gradient-to-br from-navy-600 to-brand-600 text-white shadow",
            i > idx && "border-slate-200 text-slate-500 dark:border-white/10",
          )}
        >
          <span className="block text-[10px] opacity-70">{i + 1}</span>
          {PHASE_LABEL[p]}
        </button>
      ))}
    </div>
  );
}

export function CategoryDot({ cat }: { cat?: Category }) {
  if (!cat) return null;
  return (
    <span className="chip">
      <span className="size-2 rounded-full" style={{ background: cat.color }} />
      {cat.name}
    </span>
  );
}

export function EventCard({ ev, cats, selected, onSelect }: { ev: EventItem; cats: Category[]; selected?: boolean; onSelect?: () => void }) {
  const cat = cats.find((c) => c.id === ev.categoryId);
  const next = ev.recurrence.freq !== "none" ? nextOccurrence(ev) : null;
  return (
    <div className={cx("card group relative flex flex-col overflow-hidden transition hover:-translate-y-0.5 hover:shadow-md", selected && "ring-2 ring-brand-500")}>
      <div className="h-1.5" style={{ background: cat?.color ?? "linear-gradient(90deg,#3d50b8,#7c3aed)" }} />
      {onSelect && (
        <input type="checkbox" checked={!!selected} onChange={onSelect} className="absolute top-4 right-4 size-4 accent-brand-600" aria-label="Auswählen" />
      )}
      <Link to={`/veranstaltungen/${ev.id}`} className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-center gap-2 pr-6">
          {ev.favorite && <Star size={14} className="fill-amber-400 text-amber-400" />}
          <h3 className="truncate font-semibold">{ev.name}</h3>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <PhaseBadge phase={ev.phase} />
          <CategoryDot cat={cat} />
          {ev.recurrence.freq !== "none" && <span className="chip">wiederkehrend</span>}
        </div>
        <div className="mt-auto space-y-1 text-sm text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2">
            <CalendarDays size={14} /> {formatDate(next ?? ev.date)}
          </div>
          <div className="flex items-center gap-2">
            <Clock size={14} /> {ev.start}–{ev.end}
          </div>
          {ev.location && (
            <div className="flex items-center gap-2 truncate">
              <MapPin size={14} /> {ev.location}
            </div>
          )}
        </div>
      </Link>
    </div>
  );
}

// ---------- Karte (OpenStreetMap über Leaflet, benötigt Internet für Kartenkacheln) ----------

const pinIcon = L.divIcon({
  className: "",
  html: '<div style="width:22px;height:22px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:linear-gradient(135deg,#3d50b8,#7c3aed);border:2px solid white;box-shadow:0 2px 6px rgba(0,0,0,.3)"></div>',
  iconSize: [22, 22],
  iconAnchor: [11, 22],
});

export function EventsMap({
  events,
  onPick,
  pick,
  height = 480,
}: {
  events: { id: string; name: string; lat?: number; lng?: number; location?: string }[];
  onPick?: (lat: number, lng: number) => void;
  pick?: { lat?: number; lng?: number };
  height?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const online = useOnline();
  const blocked = inArtifact();
  const pickRef = useRef(onPick);
  pickRef.current = onPick;

  useEffect(() => {
    if (!ref.current || map.current || blocked) return;
    map.current = L.map(ref.current, { zoomControl: true }).setView([51.16, 10.45], 6);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "© OpenStreetMap-Mitwirkende",
      maxZoom: 19,
    }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    map.current.on("click", (e: L.LeafletMouseEvent) => pickRef.current?.(e.latlng.lat, e.latlng.lng));
    return () => {
      map.current?.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    if (!map.current || !layer.current) return;
    layer.current.clearLayers();
    const pts: L.LatLngExpression[] = [];
    for (const e of events) {
      if (e.lat == null || e.lng == null) continue;
      pts.push([e.lat, e.lng]);
      L.marker([e.lat, e.lng], { icon: pinIcon })
        .bindPopup(`<strong>${escapeHtml(e.name)}</strong><br>${escapeHtml(e.location ?? "")}<br><a href="#/veranstaltungen/${e.id}">Öffnen</a>`)
        .addTo(layer.current);
    }
    if (pick?.lat != null && pick.lng != null) {
      L.marker([pick.lat, pick.lng], { icon: pinIcon }).addTo(layer.current);
      map.current.setView([pick.lat, pick.lng], Math.max(map.current.getZoom(), 14));
    } else if (pts.length) map.current.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 15 });
  }, [events, pick?.lat, pick?.lng]);

  if (blocked)
    return (
      <Notice kind="unavailable">
        <strong>Karte: im claude.ai-Artefakt nicht verfügbar.</strong> claude.ai lädt hier keine Kartenkacheln von fremden Servern. Ort als Text funktioniert; in der eigenständig installierten App erscheint die Karte.
        {events.some((e) => e.lat != null) && ` ${events.filter((e) => e.lat != null).length} Veranstaltungen haben bereits eine gespeicherte Position.`}
      </Notice>
    );
  return (
    <div>
      {!online && (
        <Notice kind="offline" className="mb-2">
          Offline: Kartenkacheln können nicht geladen werden. Gespeicherte Orte bleiben erhalten.
        </Notice>
      )}
      <div ref={ref} style={{ height }} className="z-0 w-full rounded-2xl border border-slate-200 dark:border-white/10" />
    </div>
  );
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Adresse → Koordinaten über OpenStreetMap Nominatim (nur online). */
export async function geocode(q: string): Promise<{ lat: number; lng: number; label: string } | null> {
  const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&accept-language=de&q=${encodeURIComponent(q)}`);
  if (!res.ok) throw new Error("Adresssuche nicht erreichbar.");
  const data = (await res.json()) as { lat: string; lon: string; display_name: string }[];
  if (!data[0]) return null;
  return { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon), label: data[0].display_name };
}

// ---------- Kategorien verwalten ----------

const PALETTE = ["#3d50b8", "#7c3aed", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444", "#ec4899", "#64748b"];

export function CategoryManager({ open, onClose, scope }: { open: boolean; onClose: () => void; scope: "event" | "file" }) {
  const [cats, setCats] = useState<Category[]>([]);
  const [name, setName] = useState("");
  const [color, setColor] = useState(PALETTE[0]);
  const load = () => db.categories.where("scope").equals(scope).toArray().then(setCats);
  useEffect(() => {
    if (open) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const add = async () => {
    if (!name.trim()) return;
    try {
      await db.categories.add({ id: uid(), name: name.trim(), color, scope });
      setName("");
      await load();
    } catch (e) {
      toastError(e);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title={scope === "event" ? "Veranstaltungskategorien" : "Dateikategorien"}>
      <div className="space-y-2">
        {cats.map((c) => (
          <div key={c.id} className="flex items-center gap-2">
            <input type="color" value={c.color} onChange={async (e) => { await db.categories.update(c.id, { color: e.target.value }); void load(); }} className="size-9 rounded-lg" />
            <input className="input" value={c.name} onChange={(e) => setCats(cats.map((x) => (x.id === c.id ? { ...x, name: e.target.value } : x)))} onBlur={(e) => db.categories.update(c.id, { name: e.target.value })} />
            <button className="icon-btn text-red-600" onClick={async () => { await db.categories.delete(c.id); void load(); }} aria-label="Löschen">
              <Trash2 size={16} />
            </button>
          </div>
        ))}
        {cats.length === 0 && <p className="text-sm text-slate-500">Noch keine Kategorien.</p>}
      </div>
      <div className="mt-5 flex items-end gap-2 border-t border-slate-200 pt-4 dark:border-white/10">
        <Field label="Neue Kategorie" className="flex-1">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} placeholder="z. B. Konzert, Schulfest" />
        </Field>
        <div className="flex gap-1 pb-1">
          {PALETTE.map((p) => (
            <button key={p} onClick={() => setColor(p)} className={cx("size-6 rounded-full", color === p && "ring-2 ring-offset-2 ring-brand-500")} style={{ background: p }} aria-label={p} />
          ))}
        </div>
        <button className="btn-primary" onClick={add}>
          <Plus size={16} />
        </button>
      </div>
    </Modal>
  );
}
