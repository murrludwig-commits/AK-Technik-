import { addDays, berlinDay, weekdayMonday } from "./time";

export type CalendarView = "monat" | "woche" | "tag" | "liste";

export const CALENDARS = [
  { key: "ak", name: "AK-Technik-Kalender", short: "AK Technik", color: "#22d3ee" },
  { key: "veranstaltungen", name: "Veranstaltungskalender", short: "Veranstaltungen", color: "#818cf8" },
  { key: "schuljahr", name: "Schuljahreskalender", short: "Schuljahr", color: "#fbbf24" },
] as const;
export type CalendarKey = (typeof CALENDARS)[number]["key"];

export const EVENT_KINDS = [
  { key: "schulveranstaltung", label: "Schulveranstaltung" },
  { key: "besprechung", label: "Besprechung" },
  { key: "probe", label: "Probe" },
  { key: "aufbau", label: "Aufbau" },
  { key: "abbau", label: "Abbau" },
  { key: "wartung", label: "Wartung" },
  { key: "inventur", label: "Inventur" },
  { key: "ferien", label: "Ferien / unterrichtsfrei" },
  { key: "eigener", label: "Sonstiger Termin" },
  { key: "auftrag", label: "Auftrag" },
] as const;

export function isCalendarKey(v: string): v is CalendarKey {
  return CALENDARS.some((c) => c.key === v);
}

export function kindLabel(k: string): string {
  return EVENT_KINDS.find((e) => e.key === k)?.label ?? k;
}

/** Sichtbarer Zeitraum [von, bis) als Kalendertage für eine Ansicht. */
export function viewRange(view: CalendarView, day: string): { from: string; to: string } {
  if (view === "tag") return { from: day, to: addDays(day, 1) };
  if (view === "woche") {
    const from = addDays(day, -weekdayMonday(day));
    return { from, to: addDays(from, 7) };
  }
  if (view === "liste") return { from: day, to: addDays(day, 42) };
  // Monat: volle Wochen (Mo–So) um den Monat herum
  const first = `${day.slice(0, 7)}-01`;
  const from = addDays(first, -weekdayMonday(first));
  const nextMonth = addDays(`${day.slice(0, 7)}-28`, 4).slice(0, 7) + "-01";
  const lastDay = addDays(nextMonth, -1);
  const to = addDays(lastDay, 7 - weekdayMonday(lastDay));
  return { from, to };
}

/** Datum für „zurück“/„weiter“ in einer Ansicht. */
export function stepDay(view: CalendarView, day: string, dir: 1 | -1): string {
  if (view === "tag") return addDays(day, dir);
  if (view === "woche") return addDays(day, 7 * dir);
  if (view === "liste") return addDays(day, 42 * dir);
  const [y, m] = day.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + dir, 1));
  return d.toISOString().slice(0, 10);
}

export interface CalEvent {
  id: string;
  calendar_key: string;
  title: string;
  kind: string;
  starts_at: string;
  ends_at: string;
  all_day: boolean;
  cancelled: boolean;
  order_id: string | null;
  location: string | null;
}

/** Alle Kalendertage (deutsche Zeit), die ein Termin berührt. */
export function eventDays(e: Pick<CalEvent, "starts_at" | "ends_at">): string[] {
  const start = berlinDay(new Date(e.starts_at));
  // Ende exklusiv: Termin bis 00:00 zählt nicht zum Folgetag
  const endInstant = new Date(new Date(e.ends_at).getTime() - 1);
  const end = endInstant < new Date(e.starts_at) ? start : berlinDay(endInstant);
  const days: string[] = [];
  for (let d = start; d <= end && days.length < 62; d = addDays(d, 1)) days.push(d);
  return days;
}

/** Ein .ics-Feld maskieren (RFC 5545). */
export function icsEscape(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

export function icsDate(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}
