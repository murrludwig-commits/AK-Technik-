import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CALENDARS, type CalEvent, eventDays, isCalendarKey, viewRange } from "./calendar";
import { addDays, berlinDay, berlinDayStart } from "./time";

/** Ein Kalendertag des Monatsrasters mit seinen Terminen (für Bild, Word und PDF). */
export interface ExportDay {
  day: string;
  inMonth: boolean;
  events: { title: string; time: string; color: string; cancelled: boolean }[];
}

export interface MonthExport {
  month: string;           // YYYY-MM
  title: string;           // z. B. „Dezember 2026“
  calendars: { name: string; color: string }[];
  weeks: ExportDay[][];
}

const monthFmt = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric", timeZone: "UTC" });
const tFmt = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

/** Datum (YYYY-MM-DD) und Kalenderauswahl aus der Adresse lesen. */
export function exportParams(datum: string | undefined, kal: string | undefined): { day: string; keys: string[] } {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(datum ?? "") ? datum! : berlinDay(new Date());
  const keys = kal ? kal.split(",").filter(isCalendarKey) : CALENDARS.map((c) => c.key);
  return { day, keys: keys.length ? keys : CALENDARS.map((c) => c.key) };
}

/** Termine eines Monats laden (mit den Rechten der angemeldeten Person) und ins Wochenraster legen. */
export async function loadMonthExport(supabase: SupabaseClient, day: string, keys: string[]): Promise<MonthExport> {
  const { from, to } = viewRange("monat", day);
  const { data } = await supabase
    .from("events")
    .select("id, calendar_key, title, kind, starts_at, ends_at, all_day, cancelled, order_id, location")
    .in("calendar_key", keys)
    .lt("starts_at", berlinDayStart(to).toISOString())
    .gte("ends_at", berlinDayStart(from).toISOString())
    .order("starts_at")
    .limit(1000);
  const color = new Map<string, string>(CALENDARS.map((c) => [c.key, c.color]));
  const byDay = new Map<string, ExportDay["events"]>();
  for (const e of (data ?? []) as CalEvent[]) {
    for (const d of eventDays(e)) {
      if (d < from || d >= to) continue;
      const time = e.all_day || berlinDay(new Date(e.starts_at)) !== d ? "" : tFmt.format(new Date(e.starts_at));
      byDay.set(d, [...(byDay.get(d) ?? []), { title: e.title, time, color: color.get(e.calendar_key) ?? "#22d3ee", cancelled: e.cancelled }]);
    }
  }
  const month = day.slice(0, 7);
  const weeks: ExportDay[][] = [];
  for (let d = from; d < to; d = addDays(d, 1)) {
    if (weeks.length === 0 || weeks[weeks.length - 1].length === 7) weeks.push([]);
    weeks[weeks.length - 1].push({ day: d, inMonth: d.slice(0, 7) === month, events: byDay.get(d) ?? [] });
  }
  return {
    month,
    title: monthFmt.format(new Date(`${month}-01T00:00:00Z`)),
    calendars: CALENDARS.filter((c) => keys.includes(c.key)).map((c) => ({ name: c.name, color: c.color })),
    weeks,
  };
}
