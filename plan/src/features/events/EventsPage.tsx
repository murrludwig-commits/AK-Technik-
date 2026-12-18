import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import {
  Archive,
  ArchiveRestore,
  BarChart3,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Copy,
  LayoutGrid,
  List,
  Map as MapIcon,
  Plus,
  Search,
  Star,
  Tags,
  Trash2,
  X,
} from "lucide-react";
import { db } from "../../lib/db";
import { useSettings } from "../../lib/settings";
import { PHASE_LABEL, PHASES, type EventItem, type Phase } from "../../lib/types";
import { MONTHS, WEEKDAYS, addDays, formatDate, nextOccurrence, occurrences, toISODate } from "../../lib/dates";
import { bulkUpdateEvents, createEvent, duplicateEvent, setArchived, trashEvents } from "../../lib/events";
import { toast } from "../../lib/toast";
import { EmptyState, PageHeader, Segmented, cx, useConfirm } from "../../components/ui";
import { CategoryDot, CategoryManager, EventCard, EventsMap, PhaseBadge } from "./shared";
import { EventStats } from "./EventStats";

type View = "list" | "calendar" | "tiles" | "map" | "stats";

export default function EventsPage({ archive = false }: { archive?: boolean }) {
  const { settings, update } = useSettings();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const [view, setView] = useState<View>(settings.eventView);
  const [q, setQ] = useState("");
  const [phase, setPhase] = useState<Phase | "">("");
  const [cat, setCat] = useState("");
  const [time, setTime] = useState<"all" | "upcoming" | "past">("all");
  const [onlyFav, setOnlyFav] = useState(false);
  const [sort, setSort] = useState(settings.eventSort);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [catOpen, setCatOpen] = useState(false);

  const events = useLiveQuery(() => db.events.toArray(), [], []);
  const cats = useLiveQuery(() => db.categories.where("scope").equals("event").toArray(), [], []);

  const filtered = useMemo(() => {
    const today = toISODate(new Date());
    const ql = q.trim().toLowerCase();
    let list = events.filter((e) => !e.deletedAt && e.archived === archive);
    if (ql)
      list = list.filter((e) =>
        [e.name, e.description, e.location, e.responsible.join(" "), e.equipment.join(" "), Object.values(e.customFields).join(" ")]
          .join(" ")
          .toLowerCase()
          .includes(ql),
      );
    if (phase) list = list.filter((e) => e.phase === phase);
    if (cat) list = list.filter((e) => e.categoryId === cat);
    if (onlyFav) list = list.filter((e) => e.favorite);
    if (time === "upcoming") list = list.filter((e) => (nextOccurrence(e) ?? "") >= today);
    if (time === "past") list = list.filter((e) => (e.endDate ?? e.date) < today && e.recurrence.freq === "none");
    const by = {
      "date-asc": (a: EventItem, b: EventItem) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start),
      "date-desc": (a: EventItem, b: EventItem) => b.date.localeCompare(a.date),
      name: (a: EventItem, b: EventItem) => a.name.localeCompare(b.name, "de"),
      updated: (a: EventItem, b: EventItem) => b.updatedAt.localeCompare(a.updatedAt),
    }[sort];
    return [...list].sort(by);
  }, [events, q, phase, cat, onlyFav, time, sort, archive]);

  const setViewPersist = (v: View) => {
    setView(v);
    if (v !== "stats") void update({ eventView: v });
  };

  const toggle = (id: string) => {
    const s = new Set(selected);
    if (s.has(id)) s.delete(id);
    else s.add(id);
    setSelected(s);
  };

  const ids = [...selected];
  const bulkDelete = async () => {
    const ok = await confirm({
      title: `${ids.length} Veranstaltung(en) löschen?`,
      text: "Sie werden in den Papierkorb verschoben und können dort wiederhergestellt werden. Vorher wird automatisch ein Backup erstellt.",
      confirmLabel: "In Papierkorb",
      danger: true,
    });
    if (!ok) return;
    await trashEvents(ids);
    setSelected(new Set());
    toast(`${ids.length} Veranstaltung(en) gelöscht`, "success", { label: "Papierkorb", run: () => navigate("/papierkorb") });
  };

  const newEvent = async (date?: string) => {
    const ev = await createEvent(date ? { date } : {});
    navigate(`/veranstaltungen/${ev.id}?neu=1`);
  };

  return (
    <div className="animate-fade-in">
      <PageHeader
        title={archive ? "Archiv" : "Veranstaltungen"}
        subtitle={archive ? `${filtered.length} archivierte Veranstaltungen – unbegrenzt gespeichert` : `${filtered.length} Veranstaltungen`}
        icon={archive ? <Archive size={22} /> : <CalendarDays size={22} />}
        actions={
          <>
            {!archive && (
              <button className="btn-secondary" onClick={() => setCatOpen(true)}>
                <Tags size={16} /> Kategorien
              </button>
            )}
            {!archive && (
              <button className="btn-primary" onClick={() => newEvent()}>
                <Plus size={16} /> Neue Veranstaltung
              </button>
            )}
          </>
        }
      />

      {/* Werkzeugleiste */}
      <div className="card mb-4 flex flex-wrap items-center gap-2 p-3">
        <div className="relative min-w-48 flex-1">
          <Search size={16} className="absolute top-1/2 left-3 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Suchen (Name, Ort, Personen, Technik…)" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className="input w-auto" value={phase} onChange={(e) => setPhase(e.target.value as Phase | "")}>
          <option value="">Alle Phasen</option>
          {PHASES.map((p) => (
            <option key={p} value={p}>
              {PHASE_LABEL[p]}
            </option>
          ))}
        </select>
        <select className="input w-auto" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">Alle Kategorien</option>
          {cats.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select className="input w-auto" value={time} onChange={(e) => setTime(e.target.value as typeof time)}>
          <option value="all">Alle Termine</option>
          <option value="upcoming">Bevorstehend</option>
          <option value="past">Vergangen</option>
        </select>
        <select
          className="input w-auto"
          value={sort}
          onChange={(e) => {
            const v = e.target.value as typeof sort;
            setSort(v);
            void update({ eventSort: v });
          }}
        >
          <option value="date-asc">Datum ↑</option>
          <option value="date-desc">Datum ↓</option>
          <option value="name">Name A–Z</option>
          <option value="updated">Zuletzt geändert</option>
        </select>
        <button className={cx("icon-btn", onlyFav && "text-amber-500")} onClick={() => setOnlyFav(!onlyFav)} title="Nur Favoriten">
          <Star size={18} className={onlyFav ? "fill-amber-400" : ""} />
        </button>
        <div className="ml-auto">
          <Segmented
            value={view}
            onChange={setViewPersist}
            size="sm"
            options={[
              { value: "list", label: <List size={16} />, title: "Liste" },
              { value: "calendar", label: <CalendarDays size={16} />, title: "Kalender" },
              { value: "tiles", label: <LayoutGrid size={16} />, title: "Kacheln" },
              { value: "map", label: <MapIcon size={16} />, title: "Karte" },
              { value: "stats", label: <BarChart3 size={16} />, title: "Statistik" },
            ]}
          />
        </div>
      </div>

      {/* Mehrfachbearbeitung */}
      {selected.size > 0 && (
        <div className="card sticky top-2 z-20 mb-4 flex flex-wrap items-center gap-2 border-brand-300 p-3 dark:border-brand-500/40">
          <span className="text-sm font-medium">{selected.size} ausgewählt</span>
          <select className="input w-auto" defaultValue="" onChange={async (e) => { if (e.target.value) { await bulkUpdateEvents(ids, { phase: e.target.value as Phase }); toast("Phase geändert", "success"); e.target.value = ""; } }}>
            <option value="">Phase setzen…</option>
            {PHASES.map((p) => (
              <option key={p} value={p}>
                {PHASE_LABEL[p]}
              </option>
            ))}
          </select>
          <select className="input w-auto" defaultValue="" onChange={async (e) => { if (e.target.value) { await bulkUpdateEvents(ids, { categoryId: e.target.value === "-" ? undefined : e.target.value }); toast("Kategorie geändert", "success"); e.target.value = ""; } }}>
            <option value="">Kategorie setzen…</option>
            <option value="-">Keine</option>
            {cats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <button className="btn-secondary" onClick={async () => { await setArchived(ids, !archive); setSelected(new Set()); toast(archive ? "Wiederhergestellt" : "Archiviert", "success"); }}>
            {archive ? <ArchiveRestore size={16} /> : <Archive size={16} />} {archive ? "Aus Archiv holen" : "Archivieren"}
          </button>
          <button className="btn-secondary" onClick={async () => { for (const id of ids) await duplicateEvent(id); setSelected(new Set()); toast("Dupliziert", "success"); }}>
            <Copy size={16} /> Duplizieren
          </button>
          <button className="btn-danger" onClick={bulkDelete}>
            <Trash2 size={16} /> Löschen
          </button>
          <button className="icon-btn ml-auto" onClick={() => setSelected(new Set())} aria-label="Auswahl aufheben">
            <X size={18} />
          </button>
        </div>
      )}

      {view === "stats" ? (
        <EventStats events={events.filter((e) => !e.deletedAt)} cats={cats} />
      ) : filtered.length === 0 && view !== "calendar" && view !== "map" ? (
        <EmptyState
          icon={<CalendarDays size={36} />}
          title={events.length === 0 ? "Noch keine Veranstaltungen" : "Keine Treffer"}
          text={events.length === 0 ? "Lege deine erste Veranstaltung an. Alles wird nur lokal auf diesem Gerät gespeichert." : "Passe Suche oder Filter an."}
          action={!archive && <button className="btn-primary" onClick={() => newEvent()}><Plus size={16} /> Veranstaltung anlegen</button>}
        />
      ) : view === "list" ? (
        <div className="card overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs tracking-wide text-slate-500 uppercase dark:bg-white/[0.03]">
              <tr>
                <th className="w-10 p-3">
                  <input
                    type="checkbox"
                    className="accent-brand-600"
                    checked={selected.size === filtered.length && filtered.length > 0}
                    onChange={(e) => setSelected(e.target.checked ? new Set(filtered.map((x) => x.id)) : new Set())}
                    aria-label="Alle auswählen"
                  />
                </th>
                <th className="p-3">Name</th>
                <th className="hidden p-3 md:table-cell">Datum</th>
                <th className="hidden p-3 lg:table-cell">Ort</th>
                <th className="p-3">Phase</th>
                <th className="hidden p-3 xl:table-cell">Kategorie</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/5">
              {filtered.map((e) => (
                <tr key={e.id} className={cx("cursor-pointer hover:bg-slate-50 dark:hover:bg-white/[0.03]", selected.has(e.id) && "bg-brand-50/60 dark:bg-brand-500/10")} onClick={() => navigate(`/veranstaltungen/${e.id}`)}>
                  <td className="p-3" onClick={(x) => x.stopPropagation()}>
                    <input type="checkbox" className="accent-brand-600" checked={selected.has(e.id)} onChange={() => toggle(e.id)} aria-label={`${e.name} auswählen`} />
                  </td>
                  <td className="p-3">
                    <div className="flex items-center gap-2 font-medium">
                      {e.favorite && <Star size={13} className="fill-amber-400 text-amber-400" />}
                      {e.name}
                    </div>
                    <div className="text-xs text-slate-500 md:hidden">{formatDate(e.date)}</div>
                  </td>
                  <td className="hidden p-3 whitespace-nowrap md:table-cell">
                    {formatDate(e.recurrence.freq !== "none" ? nextOccurrence(e) ?? e.date : e.date)} · {e.start}
                  </td>
                  <td className="hidden max-w-48 truncate p-3 lg:table-cell">{e.location || "–"}</td>
                  <td className="p-3">
                    <PhaseBadge phase={e.phase} />
                  </td>
                  <td className="hidden p-3 xl:table-cell">
                    <CategoryDot cat={cats.find((c) => c.id === e.categoryId)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : view === "tiles" ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((e) => (
            <EventCard key={e.id} ev={e} cats={cats} selected={selected.has(e.id)} onSelect={() => toggle(e.id)} />
          ))}
        </div>
      ) : view === "calendar" ? (
        <CalendarView events={filtered} onNew={archive ? undefined : newEvent} />
      ) : (
        <div>
          <EventsMap events={filtered} />
          <p className="mt-2 text-xs text-slate-500">
            {filtered.filter((e) => e.lat == null).length} Veranstaltungen ohne Kartenposition – in der Veranstaltung unter „Ort“ festlegen.
          </p>
        </div>
      )}

      <CategoryManager open={catOpen} onClose={() => setCatOpen(false)} scope="event" />
    </div>
  );
}

function CalendarView({ events, onNew }: { events: EventItem[]; onNew?: (date: string) => void }) {
  const navigate = useNavigate();
  const [cursor, setCursor] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const first = cursor;
  const offset = (first.getDay() + 6) % 7; // Montag = 0
  const gridStart = addDays(first, -offset);
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const gridEnd = days[41];
  const byDay = new Map<string, EventItem[]>();
  for (const e of events) {
    for (const d of occurrences(e, gridStart, gridEnd)) {
      // mehrtägige Veranstaltungen über alle Tage zeigen
      const span = e.endDate && e.endDate > e.date ? Math.round((Date.parse(e.endDate) - Date.parse(e.date)) / 86400000) : 0;
      for (let i = 0; i <= span; i++) {
        const key = toISODate(addDays(new Date(d), i));
        byDay.set(key, [...(byDay.get(key) ?? []), e]);
      }
    }
  }
  const today = toISODate(new Date());
  return (
    <div className="card p-3 md:p-4">
      <div className="mb-3 flex items-center gap-2">
        <button className="icon-btn" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))} aria-label="Vorheriger Monat">
          <ChevronLeft size={18} />
        </button>
        <h2 className="min-w-40 text-center text-lg font-semibold">
          {MONTHS[cursor.getMonth()]} {cursor.getFullYear()}
        </h2>
        <button className="icon-btn" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))} aria-label="Nächster Monat">
          <ChevronRight size={18} />
        </button>
        <button className="btn-ghost ml-2" onClick={() => { const d = new Date(); setCursor(new Date(d.getFullYear(), d.getMonth(), 1)); }}>
          Heute
        </button>
      </div>
      <div className="grid grid-cols-7 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200 dark:border-white/10 dark:bg-white/10">
        {WEEKDAYS.map((w) => (
          <div key={w} className="bg-slate-50 py-2 text-center text-xs font-semibold text-slate-500 dark:bg-navy-900">
            {w}
          </div>
        ))}
        {days.map((d) => {
          const key = toISODate(d);
          const list = byDay.get(key) ?? [];
          const inMonth = d.getMonth() === cursor.getMonth();
          return (
            <div
              key={key}
              onDoubleClick={() => onNew?.(key)}
              className={cx("min-h-20 bg-white p-1 md:min-h-28 dark:bg-navy-900/80", !inMonth && "opacity-40")}
            >
              <div className="flex items-center justify-between">
                <span className={cx("inline-flex size-6 items-center justify-center rounded-full text-xs", key === today && "bg-brand-600 font-bold text-white")}>{d.getDate()}</span>
                {onNew && (
                  <button className="hidden size-5 items-center justify-center rounded text-slate-400 hover:bg-slate-100 md:flex dark:hover:bg-white/10" onClick={() => onNew(key)} aria-label="Veranstaltung an diesem Tag anlegen">
                    <Plus size={12} />
                  </button>
                )}
              </div>
              <div className="mt-0.5 space-y-0.5">
                {list.slice(0, 3).map((e) => (
                  <button
                    key={e.id + key}
                    onClick={() => navigate(`/veranstaltungen/${e.id}`)}
                    className="block w-full truncate rounded-md bg-gradient-to-r from-navy-600 to-brand-600 px-1.5 py-0.5 text-left text-[11px] font-medium text-white"
                    title={`${e.name} · ${e.start}`}
                  >
                    <span className="hidden md:inline">{e.start} </span>
                    {e.name}
                  </button>
                ))}
                {list.length > 3 && <div className="px-1 text-[10px] text-slate-500">+{list.length - 3} weitere</div>}
              </div>
            </div>
          );
        })}
      </div>
      {onNew && <p className="mt-2 text-xs text-slate-500">Tipp: Doppelklick auf einen Tag legt dort eine Veranstaltung an. Aktuell angezeigt: {formatDate(toISODate(cursor), { month: "long", year: "numeric" })}.</p>}
    </div>
  );
}
