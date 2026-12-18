import { PHASE_LABEL, PHASES, type Category, type EventItem } from "../../lib/types";
import { MONTHS, toISODate } from "../../lib/dates";

function Bars({ rows, color = "from-navy-500 to-brand-500" }: { rows: { label: string; value: number; swatch?: string }[]; color?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="space-y-2">
      {rows.map((r) => (
        <div key={r.label} className="grid grid-cols-[8rem_1fr_2.5rem] items-center gap-3 text-sm">
          <span className="flex items-center gap-2 truncate text-slate-600 dark:text-slate-300">
            {r.swatch && <span className="size-2.5 shrink-0 rounded-full" style={{ background: r.swatch }} />}
            {r.label}
          </span>
          <div className="h-2.5 rounded-full bg-slate-100 dark:bg-white/5">
            <div className={`h-full rounded-full bg-gradient-to-r ${color}`} style={{ width: `${(r.value / max) * 100}%` }} />
          </div>
          <span className="text-right font-medium tabular-nums">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

export function StatTile({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <div className="card p-4">
      <div className="text-xs font-medium tracking-wide text-slate-500 uppercase">{label}</div>
      <div className="mt-1 text-3xl font-semibold tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

export function EventStats({ events, cats }: { events: EventItem[]; cats: Category[] }) {
  const today = toISODate(new Date());
  const active = events.filter((e) => !e.archived);
  const upcoming = active.filter((e) => e.date >= today).length;
  const year = new Date().getFullYear();
  const months = MONTHS.map((m, i) => ({
    label: m,
    value: events.filter((e) => e.date.startsWith(`${year}-${String(i + 1).padStart(2, "0")}`)).length,
  }));
  const openReminders = events.reduce((n, e) => n + e.reminders.filter((r) => !r.done).length, 0);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label="Aktiv" value={active.length} />
        <StatTile label="Bevorstehend" value={upcoming} />
        <StatTile label="Archiviert" value={events.filter((e) => e.archived).length} />
        <StatTile label="Offene Erinnerungen" value={openReminders} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card p-5">
          <h3 className="panel-title mb-4">Nach Phase (aktive Veranstaltungen)</h3>
          <Bars rows={PHASES.map((p) => ({ label: PHASE_LABEL[p], value: active.filter((e) => e.phase === p).length }))} />
        </div>
        <div className="card p-5">
          <h3 className="panel-title mb-4">Nach Kategorie</h3>
          <Bars
            rows={[
              ...cats.map((c) => ({ label: c.name, value: events.filter((e) => e.categoryId === c.id).length, swatch: c.color })),
              { label: "Ohne Kategorie", value: events.filter((e) => !e.categoryId).length, swatch: "#94a3b8" },
            ]}
          />
        </div>
        <div className="card p-5 lg:col-span-2">
          <h3 className="panel-title mb-4">Veranstaltungen pro Monat {year}</h3>
          <Bars rows={months} />
        </div>
      </div>
    </div>
  );
}
