import { useNavigate, Link } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowRight, Bell, Bot, Box, CalendarDays, Clock, DatabaseBackup, FolderOpen, History, PenTool, Plus, Search, Sparkles, Star } from "lucide-react";
import { db } from "../../lib/db";
import { useSettings, type WidgetId } from "../../lib/settings";
import type { RecentEntry } from "../../lib/types";
import { addDays, formatDate, formatDateTime, nextOccurrence, occurrences, relativeTime, toISODate } from "../../lib/dates";
import { createEvent, updateEvent } from "../../lib/events";
import { createPoster } from "../../lib/poster";
import { createFloorplan } from "../../lib/floorplan";
import { cx } from "../../components/ui";
import { inArtifact } from "../../lib/platform";
import { PhaseBadge } from "../events/shared";
import { StatTile } from "../events/EventStats";
import { TYPE_ICON, hitLink } from "../system/CommandPalette";

function Widget({ title, icon, children, action, className }: { title: string; icon: React.ReactNode; children: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <section className={cx("card p-5", className)}>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="flex items-center gap-2 panel-title">
          <span className="text-brand-500">{icon}</span>
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export default function Dashboard({ onSearch }: { onSearch: () => void }) {
  const { settings } = useSettings();
  const navigate = useNavigate();
  const events = useLiveQuery(() => db.events.filter((e) => !e.deletedAt).toArray(), [], []);
  const posters = useLiveQuery(() => db.posters.filter((p) => !p.deletedAt).toArray(), [], []);
  const plans = useLiveQuery(() => db.floorplans.filter((p) => !p.deletedAt).toArray(), [], []);
  const files = useLiveQuery(() => db.files.filter((f) => !f.deletedAt).toArray(), [], []);
  const recent = useLiveQuery(async () => ((await db.kv.get("recent"))?.value as RecentEntry[]) ?? [], [], []);
  const lastBackup = useLiveQuery(() => db.backups.orderBy("at").reverse().first(), []);
  const m = settings.modules;
  const hour = new Date().getHours();
  const greeting = hour < 11 ? "Guten Morgen" : hour < 18 ? "Guten Tag" : "Guten Abend";
  const today = new Date();
  const todayIso = toISODate(today);

  const upcoming = events
    .filter((e) => !e.archived)
    .flatMap((e) => occurrences(e, new Date(today.getFullYear(), today.getMonth(), today.getDate()), addDays(today, 120), 5).map((d) => ({ e, d })))
    .sort((a, b) => a.d.localeCompare(b.d) || a.e.start.localeCompare(b.e.start))
    .slice(0, 6);

  const reminders = events
    .filter((e) => !e.archived)
    .flatMap((e) => e.reminders.filter((r) => !r.done).map((r) => ({ e, r })))
    .filter(({ r }) => Date.parse(r.at) < addDays(today, 7).getTime())
    .sort((a, b) => a.r.at.localeCompare(b.r.at))
    .slice(0, 8);

  const nameOf = (r: RecentEntry) =>
    ({ event: events, poster: posters, floorplan: plans, file: files })[r.type].find((x: { id: string }) => x.id === r.id) as { name: string } | undefined;

  const favorites = [
    ...events.filter((e) => e.favorite).map((e) => ({ type: "event" as const, id: e.id, name: e.name })),
    ...posters.filter((e) => e.favorite).map((e) => ({ type: "poster" as const, id: e.id, name: e.name })),
    ...plans.filter((e) => e.favorite).map((e) => ({ type: "floorplan" as const, id: e.id, name: e.name })),
    ...files.filter((e) => e.favorite).map((e) => ({ type: "file" as const, id: e.id, name: e.name })),
  ];

  const widgets: Record<WidgetId, React.ReactNode> = {
    areas: (
      <div className="grid gap-4 md:grid-cols-3">
        {m.events && (
          <AreaCard to="/veranstaltungen" title="Veranstaltungsverwaltung" text="Planen, organisieren, Kalender, Karte, Archiv" icon={<CalendarDays size={26} />} stat={`${events.filter((e) => !e.archived).length} aktiv`} gradient="from-navy-700 to-navy-500" onNew={async () => { const ev = await createEvent({}); navigate(`/veranstaltungen/${ev.id}?neu=1`); }} />
        )}
        {m.poster && <AreaCard to="/plakate" title="Plakatdesigner" text="Plakate für Druck und Bildschirm, mit KI" icon={<PenTool size={26} />} stat={`${posters.length} Plakate`} gradient="from-brand-700 to-brand-500" onNew={async () => { const p = await createPoster(); navigate(`/plakate/${p.id}`); }} />}
        {m.floorplan && <AreaCard to="/grundrisse" title="Grundriss- & 3D-Planer" text="Räume, Technik, 3D-Begehung, KI-Analyse" icon={<Box size={26} />} stat={`${plans.length} Grundrisse`} gradient="from-navy-600 to-brand-600" onNew={async () => { const p = await createFloorplan(); navigate(`/grundrisse/${p.id}`); }} />}
      </div>
    ),
    upcoming: m.events && (
      <Widget title="Nächste Veranstaltungen" icon={<CalendarDays size={18} />} action={<Link to="/veranstaltungen" className="text-sm font-medium text-brand-600 dark:text-brand-300">Alle</Link>}>
        {upcoming.length === 0 ? (
          <p className="text-sm text-slate-500">Keine anstehenden Termine.</p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-white/5">
            {upcoming.map(({ e, d }) => (
              <Link key={e.id + d} to={`/veranstaltungen/${e.id}`} className="flex items-center gap-3 py-2.5">
                <div className="flex w-12 flex-col items-center rounded-xl bg-brand-50 py-1 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200">
                  <span className="text-[10px] font-semibold uppercase">{formatDate(d, { month: "short" })}</span>
                  <span className="text-lg leading-none font-bold">{d.slice(8)}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{e.name}</div>
                  <div className="text-xs text-slate-500">
                    {d === todayIso ? "Heute" : formatDate(d, { weekday: "long" })} · {e.start}–{e.end}{e.location && ` · ${e.location}`}
                  </div>
                </div>
                <PhaseBadge phase={e.phase} />
              </Link>
            ))}
          </div>
        )}
      </Widget>
    ),
    reminders: m.events && (
      <Widget title="Erinnerungen & Fristen" icon={<Bell size={18} />}>
        {reminders.length === 0 ? (
          <p className="text-sm text-slate-500">Nichts fällig in den nächsten 7 Tagen.</p>
        ) : (
          <div className="space-y-2">
            {reminders.map(({ e, r }) => {
              const overdue = Date.parse(r.at) < Date.now();
              return (
                <div key={r.id} className="flex items-start gap-3 text-sm">
                  <input type="checkbox" className="mt-1 size-4 accent-brand-600" onChange={() => updateEvent(e.id, { reminders: e.reminders.map((x) => (x.id === r.id ? { ...x, done: true } : x)) })} aria-label="Erledigt" />
                  <div className="min-w-0 flex-1">
                    <Link to={`/veranstaltungen/${e.id}`} className="font-medium hover:underline">{r.text || (r.kind === "deadline" ? "Frist" : "Erinnerung")}</Link>
                    <div className={cx("text-xs", overdue ? "text-red-600" : "text-slate-500")}>
                      {e.name} · {formatDateTime(r.at)}{overdue && " · überfällig"}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Widget>
    ),
    favorites: (
      <Widget title="Favoriten" icon={<Star size={18} />}>
        {favorites.length === 0 ? (
          <p className="text-sm text-slate-500">Mit dem Stern markierte Veranstaltungen, Plakate, Grundrisse und Dateien erscheinen hier.</p>
        ) : (
          <div className="space-y-1">
            {favorites.slice(0, 10).map((f) => (
              <Link key={f.type + f.id} to={hitLink(f)} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50 dark:hover:bg-white/5">
                <span className="text-brand-500">{TYPE_ICON[f.type]}</span> <span className="truncate">{f.name}</span>
              </Link>
            ))}
          </div>
        )}
      </Widget>
    ),
    recent: (
      <Widget title="Zuletzt verwendet" icon={<History size={18} />}>
        {recent.length === 0 ? (
          <p className="text-sm text-slate-500">Noch nichts geöffnet.</p>
        ) : (
          <div className="space-y-1">
            {recent
              .map((r) => ({ r, item: nameOf(r) }))
              .filter((x) => x.item)
              .slice(0, 8)
              .map(({ r, item }) => (
                <Link key={r.type + r.id} to={hitLink(r)} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50 dark:hover:bg-white/5">
                  <span className="text-brand-500">{TYPE_ICON[r.type]}</span>
                  <span className="flex-1 truncate">{item!.name}</span>
                  <span className="text-xs text-slate-400">{relativeTime(r.at)}</span>
                </Link>
              ))}
          </div>
        )}
      </Widget>
    ),
    stats: (
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <StatTile label="Veranstaltungen" value={events.filter((e) => !e.archived).length} hint={`${events.filter((e) => e.archived).length} im Archiv`} />
        <StatTile label="Diesen Monat" value={events.filter((e) => e.date.slice(0, 7) === todayIso.slice(0, 7) || (e.recurrence.freq !== "none" && (nextOccurrence(e) ?? "").slice(0, 7) === todayIso.slice(0, 7))).length} />
        <StatTile label="Plakate · Grundrisse" value={`${posters.length} · ${plans.length}`} />
        <StatTile label="Dateien" value={files.length} />
      </div>
    ),
    backup: (
      <Widget title="Backup" icon={<DatabaseBackup size={18} />} action={<Link to="/backup" className="text-sm font-medium text-brand-600 dark:text-brand-300">Verwalten</Link>}>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {lastBackup ? <>Letzte Sicherung {relativeTime(lastBackup.at)} {lastBackup.verified === "ok" ? "✓ geprüft" : lastBackup.verified === "corrupt" ? "– beschädigt!" : ""}</> : "Noch keine Sicherung vorhanden."}
        </p>
      </Widget>
    ),
  };

  const visible = settings.dashboard.filter((w) => w.visible && widgets[w.widget]);
  const full: WidgetId[] = ["areas", "stats"];

  return (
    <div className="animate-fade-in space-y-6">
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-navy-900 via-navy-800 to-brand-800 p-6 text-white shadow-xl shadow-navy-900/20 md:p-8">
        <div className="absolute -top-20 -right-16 size-72 rounded-full bg-brand-500/30 blur-3xl" />
        <div className="relative">
          <p className="text-sm text-white/70">{today.toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
          <h1 className="mt-1 text-2xl font-semibold md:text-3xl">{greeting}!</h1>
          <p className="mt-1 text-white/70">Was möchtest du heute planen?</p>
          <div className="mt-5 flex flex-wrap gap-2">
            <button onClick={onSearch} className="flex min-w-64 flex-1 items-center gap-2 rounded-xl bg-white/10 px-4 py-2.5 text-left text-sm text-white/80 ring-1 ring-white/15 backdrop-blur transition hover:bg-white/15 md:max-w-md">
              <Search size={16} /> Alles durchsuchen…
            </button>
            {m.events && <button className="btn bg-white text-navy-900 hover:bg-white/90" onClick={async () => { const ev = await createEvent({}); navigate(`/veranstaltungen/${ev.id}?neu=1`); }}><Plus size={16} /> Veranstaltung</button>}
            {m.ai && <Link to="/assistent" className="btn bg-white/10 text-white ring-1 ring-white/20 hover:bg-white/20"><Bot size={16} /> KI-Assistent</Link>}
            {m.files && <Link to="/dateien" className="btn bg-white/10 text-white ring-1 ring-white/20 hover:bg-white/20"><FolderOpen size={16} /> Dateien</Link>}
          </div>
        </div>
      </div>

      {events.length === 0 && posters.length === 0 && plans.length === 0 && (
        <div className="card flex flex-wrap items-center gap-4 border-brand-200 p-5 dark:border-brand-500/30">
          <Sparkles className="text-brand-500" />
          <div className="min-w-0 flex-1 text-sm">
            <strong>Willkommen bei AK Technik Plan.</strong> Alle Daten bleiben auf diesem Gerät.{" "}
            {inArtifact()
              ? "Die KI läuft hier direkt über dein claude.ai-Konto (kein Schlüssel nötig). Wichtig: Die Daten liegen nur in diesem Browser – speichere regelmäßig unter „Backup & Transfer“ eine Sicherungsdatei."
              : "Für KI-Funktionen hinterlege unter Einstellungen → KI einen API-Schlüssel. Für Datensicherheit empfiehlt sich zusätzlich ein externer Backup-Ordner."}
          </div>
          <Link to="/einstellungen#ki" className="btn-secondary">KI einrichten</Link>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {visible.map((w) => (
          <div key={w.widget} className={full.includes(w.widget) ? "lg:col-span-2" : ""}>
            {widgets[w.widget]}
          </div>
        ))}
      </div>
      {!visible.length && <p className="text-sm text-slate-500">Alle Dashboard-Bereiche sind ausgeblendet (Einstellungen → Dashboard).</p>}
      <p className="text-center text-xs text-slate-400"><Clock size={12} className="inline" /> Tastenkürzel: Suche mit Strg/⌘+K</p>
    </div>
  );
}

function AreaCard({ to, title, text, icon, stat, gradient, onNew }: { to: string; title: string; text: string; icon: React.ReactNode; stat: string; gradient: string; onNew: () => void }) {
  return (
    <div className="card group relative overflow-hidden transition hover:-translate-y-1 hover:shadow-lg">
      <Link to={to} className="block p-5">
        <div className={cx("mb-4 flex size-14 items-center justify-center rounded-2xl bg-gradient-to-br text-white shadow-lg", gradient)}>{icon}</div>
        <h3 className="pr-8 text-lg font-semibold break-words hyphens-auto">{title}</h3>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{text}</p>
        <div className="mt-4 flex items-center justify-between text-sm">
          <span className="chip">{stat}</span>
          <span className="flex items-center gap-1 font-medium text-brand-600 dark:text-brand-300">
            Öffnen <ArrowRight size={15} className="transition group-hover:translate-x-1" />
          </span>
        </div>
      </Link>
      <button onClick={onNew} className="absolute top-4 right-4 icon-btn size-9 bg-slate-100 dark:bg-white/10" title="Neu anlegen">
        <Plus size={16} />
      </button>
    </div>
  );
}
