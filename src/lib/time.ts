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
