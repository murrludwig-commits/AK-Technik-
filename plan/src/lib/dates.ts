// Datumshilfen (deutsche Darstellung, wiederkehrende Termine).
import type { EventItem } from "./types";

export const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
export const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

export function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseISODate(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function formatDate(s?: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" }): string {
  if (!s) return "–";
  return parseISODate(s).toLocaleDateString("de-DE", opts);
}

export function formatDateTime(iso?: string): string {
  if (!iso) return "–";
  return new Date(iso).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function relativeTime(iso: string): string {
  const diff = (Date.now() - Date.parse(iso)) / 1000;
  const rtf = new Intl.RelativeTimeFormat("de", { numeric: "auto" });
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(-Math.round(diff), "second");
  if (abs < 3600) return rtf.format(-Math.round(diff / 60), "minute");
  if (abs < 86400) return rtf.format(-Math.round(diff / 3600), "hour");
  if (abs < 86400 * 30) return rtf.format(-Math.round(diff / 86400), "day");
  return formatDateTime(iso);
}

export function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

/** Alle Termine einer (ggf. wiederkehrenden) Veranstaltung im Zeitraum [from, to]. */
export function occurrences(ev: EventItem, from: Date, to: Date, max = 500): string[] {
  if (!ev.date) return [];
  const start = parseISODate(ev.date);
  const r = ev.recurrence ?? { freq: "none", interval: 1 };
  if (r.freq === "none") return start >= from && start <= to ? [ev.date] : [];
  const until = r.until ? parseISODate(r.until) : to;
  const end = until < to ? until : to;
  const out: string[] = [];
  const step = Math.max(1, r.interval || 1);
  const cur = new Date(start);
  let i = 0;
  while (cur <= end && i < max) {
    if (cur >= from) out.push(toISODate(cur));
    if (r.freq === "daily") cur.setDate(cur.getDate() + step);
    else if (r.freq === "weekly") cur.setDate(cur.getDate() + 7 * step);
    else if (r.freq === "monthly") cur.setMonth(cur.getMonth() + step);
    else cur.setFullYear(cur.getFullYear() + step);
    i++;
  }
  return out;
}

/** Nächster Termin ab heute (für Dashboard). */
export function nextOccurrence(ev: EventItem, from = new Date()): string | null {
  const today = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const list = occurrences(ev, today, addDays(today, 3650), 1);
  return list[0] ?? null;
}
