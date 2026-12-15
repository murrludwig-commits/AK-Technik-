const TZ = "Europe/Berlin";

/** Abstand der deutschen Zeit zu UTC in Minuten für einen Zeitpunkt (Sommer-/Winterzeit). */
export function berlinOffsetMinutes(date: Date): number {
  const name = new Intl.DateTimeFormat("en-US", { timeZone: TZ, timeZoneName: "shortOffset" })
    .formatToParts(date)
    .find((p) => p.type === "timeZoneName")?.value ?? "GMT+1";
  const m = name.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
  if (!m) return 0;
  const minutes = Number(m[2]) * 60 + Number(m[3] ?? 0);
  return m[1] === "-" ? -minutes : minutes;
}

/**
 * Wandelt eine Eingabe aus <input type="datetime-local"> („2027-01-10T14:00“),
 * gemeint als deutsche Uhrzeit, in einen eindeutigen ISO-Zeitpunkt um.
 */
export function berlinLocalToIso(local: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null;
  const asUtc = new Date(`${local}:00Z`);
  if (Number.isNaN(asUtc.getTime())) return null;
  const offset = berlinOffsetMinutes(new Date(asUtc.getTime() - 60 * 60 * 1000));
  return new Date(asUtc.getTime() - offset * 60 * 1000).toISOString();
}

const partsFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function parts(date: Date): Record<string, string> {
  return Object.fromEntries(partsFmt.formatToParts(date).map((p) => [p.type, p.value]));
}

/** Datum in deutscher Zeit als „YYYY-MM-DD“. */
export function berlinDay(date: Date): string {
  const p = parts(date);
  return `${p.year}-${p.month}-${p.day}`;
}

/** Zeitpunkt als Wert für <input type="datetime-local"> in deutscher Zeit. */
export function isoToBerlinLocal(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = parts(d);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** Beginn eines Kalendertags (00:00 deutsche Zeit) als Date. */
export function berlinDayStart(day: string): Date {
  return new Date(berlinLocalToIso(`${day}T00:00`)!);
}

/** Kalendertag verschieben (rein kalendarisch, unabhängig von Sommerzeit). */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Wochentag 0 = Montag … 6 = Sonntag. */
export function weekdayMonday(day: string): number {
  return (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
}

/** Stunde (0–23) in deutscher Zeit. */
export function berlinHour(date: Date): number {
  return Number(parts(date).hour);
}

/** Tageszeitabhängige Begrüßung. */
export function greeting(date: Date = new Date()): string {
  const h = berlinHour(date);
  return h < 11 ? "Guten Morgen" : h < 18 ? "Guten Tag" : "Guten Abend";
}
