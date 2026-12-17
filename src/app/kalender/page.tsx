import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { can, requireUser } from "@/lib/auth";
import { CALENDARS, type CalEvent, type CalendarView, eventDays, isCalendarKey, stepDay, viewRange } from "@/lib/calendar";
import { createClient } from "@/lib/supabase/server";
import { addDays, berlinDay, berlinDayStart } from "@/lib/time";

export const metadata: Metadata = { title: "Kalender" };

type Search = Promise<{ ansicht?: string; datum?: string; kal?: string; ok?: string }>;

const VIEWS: { key: CalendarView; label: string }[] = [
  { key: "tag", label: "Tag" },
  { key: "woche", label: "Woche" },
  { key: "monat", label: "Monat" },
  { key: "liste", label: "Liste" },
];
const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const tFmt = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const dayLong = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const monthFmt = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric", timeZone: "UTC" });
const shortDay = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" });

function EventChip({ e, d, color }: { e: CalEvent; d: string; color?: string }) {
  const start = berlinDay(new Date(e.starts_at)) === d && !e.all_day ? `${tFmt.format(new Date(e.starts_at))} ` : "";
  return (
    <Link href={e.order_id ? `/auftraege/${e.order_id}` : `/kalender/${e.id}`} className={`cal-event${e.cancelled ? " is-cancelled" : ""}`} style={{ borderLeftColor: color, ["--cal-color" as string]: color }}>
      {start}{e.title}{e.cancelled ? " (abgesagt)" : ""}
    </Link>
  );
}

export default function CalendarPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Calendar searchParams={searchParams} />
    </Suspense>
  );
}

function today(): string {
  return berlinDay(new Date());
}

async function Calendar({ searchParams }: { searchParams: Search }) {
  const user = await requireUser();
  if (!can(user, "calendar.view")) return <NoAccess permission="calendar.view" />;
  const sp = await searchParams;
  const view: CalendarView = VIEWS.some((v) => v.key === sp.ansicht) ? (sp.ansicht as CalendarView) : "monat";
  const now = today();
  const day = /^\d{4}-\d{2}-\d{2}$/.test(sp.datum ?? "") ? sp.datum! : now;
  const active = (sp.kal ? sp.kal.split(",").filter(isCalendarKey) : CALENDARS.map((c) => c.key)) as string[];
  const { from, to } = viewRange(view, day);

  const supabase = await createClient();
  const { data } = await supabase
    .from("events")
    .select("id, calendar_key, title, kind, starts_at, ends_at, all_day, cancelled, order_id, location")
    .in("calendar_key", active.length ? active : ["-"])
    .lt("starts_at", berlinDayStart(to).toISOString())
    .gte("ends_at", berlinDayStart(from).toISOString())
    .order("starts_at")
    .limit(1000);
  const events = (data ?? []) as CalEvent[];

  const byDay = new Map<string, CalEvent[]>();
  for (const e of events) for (const d of eventDays(e)) if (d >= from && d < to) byDay.set(d, [...(byDay.get(d) ?? []), e]);
  const color = new Map<string, string>(CALENDARS.map((c) => [c.key, c.color]));

  const link = (over: Record<string, string>) => {
    const p = new URLSearchParams({ ansicht: view, datum: day, ...(sp.kal ? { kal: sp.kal } : {}), ...over });
    return `/kalender?${p.toString()}`;
  };
  const toggleCal = (key: string) => {
    const next = active.includes(key) ? active.filter((k) => k !== key) : [...active, key];
    return link({ kal: next.length ? next.join(",") : "-" });
  };
  const title = view === "monat" ? monthFmt.format(new Date(`${day}T00:00:00Z`)) : view === "tag" ? dayLong.format(new Date(`${day}T00:00:00Z`)) : `${shortDay.format(new Date(`${from}T00:00:00Z`))} – ${shortDay.format(new Date(`${addDays(to, -1)}T00:00:00Z`))}`;
  const days: string[] = [];
  for (let d = from; d < to; d = addDays(d, 1)) days.push(d);


  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>Kalender und Terminplanung</p>
          <h1 className="page-title">{title}</h1>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Link className="btn" href={`/kalender/export?datum=${day}&kal=${active.join(",")}`}>Exportieren</Link>
          <Link className="btn" href="/kalender/abo">Abo fürs Handy</Link>
          {can(user, "calendar.edit") && <Link href={`/kalender/neu?datum=${day}`} className="btn btn--primary">+ Termin</Link>}
          {can(user, "orders.create") && <Link href="/auftraege/neu" className="btn">+ Auftrag</Link>}
        </div>
      </header>
      {sp.ok === "geloescht" && <p role="status" className="notice notice--ok">Termin gelöscht.</p>}

      <div className="toolbar" style={{ justifyContent: "space-between" }}>
        <nav aria-label="Ansicht" className="tabs">
          {VIEWS.map((v) => <Link key={v.key} href={link({ ansicht: v.key })} aria-current={v.key === view ? "page" : undefined}>{v.label}</Link>)}
        </nav>
        <div style={{ display: "flex", gap: 8 }}>
          <Link className="btn" href={link({ datum: stepDay(view, day, -1) })} aria-label="Zurück">‹</Link>
          <Link className="btn" href={link({ datum: now })}>Heute</Link>
          <Link className="btn" href={link({ datum: stepDay(view, day, 1) })} aria-label="Weiter">›</Link>
        </div>
      </div>

      <div role="group" aria-label="Kalender ein- und ausblenden" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {CALENDARS.map((c) => (
          <Link key={c.key} href={toggleCal(c.key)} className="cal-toggle" aria-pressed={active.includes(c.key)} style={{ borderColor: c.color }}>
            <span className="cal-dot" style={{ background: active.includes(c.key) ? c.color : "transparent", borderColor: c.color }} />
            {c.name}
          </Link>
        ))}
      </div>

      {view === "monat" && (
        <div className="table-wrap">
          <div className="cal-month" role="grid" aria-label={title}>
            {WEEKDAYS.map((w) => <div key={w} className="cal-head" role="columnheader">{w}</div>)}
            {days.map((d) => {
              const inMonth = d.slice(0, 7) === day.slice(0, 7);
              const list = byDay.get(d) ?? [];
              return (
                <div key={d} role="gridcell" className={`cal-day${inMonth ? "" : " is-out"}${d === now ? " is-today" : ""}`}>
                  <Link href={link({ ansicht: "tag", datum: d })} className="cal-num" aria-label={dayLong.format(new Date(`${d}T00:00:00Z`))}>{Number(d.slice(8))}</Link>
                  {list.slice(0, 4).map((e) => <EventChip key={e.id} e={e} d={d} color={color.get(e.calendar_key)} />)}
                  {list.length > 4 && <Link href={link({ ansicht: "tag", datum: d })} className="muted" style={{ fontSize: 11 }}>+{list.length - 4} weitere</Link>}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {view === "woche" && (
        <div className="cal-week">
          {days.map((d, i) => (
            <section key={d} className={`cal-col${d === now ? " is-today" : ""}`} aria-label={dayLong.format(new Date(`${d}T00:00:00Z`))}>
              <Link href={link({ ansicht: "tag", datum: d })} className="cal-col__head">{WEEKDAYS[i]} {Number(d.slice(8))}.{Number(d.slice(5, 7))}.</Link>
              {(byDay.get(d) ?? []).map((e) => <EventChip key={e.id} e={e} d={d} color={color.get(e.calendar_key)} />)}
              {(byDay.get(d) ?? []).length === 0 && <span className="muted" style={{ fontSize: 12 }}>–</span>}
            </section>
          ))}
        </div>
      )}

      {(view === "tag" || view === "liste") && (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {days.filter((d) => view === "tag" || (byDay.get(d) ?? []).length > 0).map((d) => (
            <section key={d} className="card" aria-label={dayLong.format(new Date(`${d}T00:00:00Z`))}>
              <h2 className="card__title" style={{ fontSize: 16 }}>{dayLong.format(new Date(`${d}T00:00:00Z`))}{d === now ? " · heute" : ""}</h2>
              {(byDay.get(d) ?? []).length === 0 && <p className="muted" style={{ margin: 0 }}>Keine Termine.</p>}
              <ul className="list">
                {(byDay.get(d) ?? []).map((e) => (
                  <li key={e.id} className="list__row" style={{ justifyContent: "flex-start", gap: 14 }}>
                    <span className="muted" style={{ width: 110, fontSize: 13, flexShrink: 0 }}>{e.all_day ? "ganztägig" : `${tFmt.format(new Date(e.starts_at))} – ${tFmt.format(new Date(e.ends_at))}`}</span>
                    <span className="cal-dot" style={{ background: color.get(e.calendar_key), borderColor: color.get(e.calendar_key) }} aria-hidden="true" />
                    <span style={{ display: "flex", flexDirection: "column" }}>
                      <Link href={e.order_id ? `/auftraege/${e.order_id}` : `/kalender/${e.id}`} style={e.cancelled ? { textDecoration: "line-through" } : undefined}>{e.title}{e.cancelled ? " (abgesagt)" : ""}</Link>
                      {e.location && <span className="muted" style={{ fontSize: 12 }}>{e.location}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {view === "liste" && events.length === 0 && <p className="muted">Keine Termine in den nächsten sechs Wochen.</p>}
        </div>
      )}
    </>
  );
}
