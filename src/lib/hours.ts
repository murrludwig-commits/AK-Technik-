/** Zeiträume und Formatierung für Anwesenheit & Stunden. */
export type HoursPeriod = "schuljahr" | "monat" | "vorjahr" | "gesamt";

export const HOURS_PERIODS: Record<HoursPeriod, string> = {
  schuljahr: "Dieses Schuljahr",
  monat: "Dieser Monat",
  vorjahr: "Letztes Schuljahr",
  gesamt: "Gesamt",
};

export function isHoursPeriod(v: string): v is HoursPeriod {
  return v in HOURS_PERIODS;
}

const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** Zeitraum als [von, bis] (ISO-Datum, beide inklusive). Schuljahr: 1. August bis 31. Juli. */
export function periodRange(p: HoursPeriod, today: string): [string, string] {
  const [y, m] = today.split("-").map(Number);
  const startYear = m >= 8 ? y : y - 1;
  switch (p) {
    case "schuljahr":
      return [iso(startYear, 8, 1), iso(startYear + 1, 7, 31)];
    case "vorjahr":
      return [iso(startYear - 1, 8, 1), iso(startYear, 7, 31)];
    case "monat": {
      const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
      return [iso(y, m, 1), iso(y, m, last)];
    }
    default:
      return ["2000-01-01", "2999-12-31"];
  }
}

/** Stunden deutsch formatiert, z. B. 3,5 h oder 12 h. */
export function formatHours(h: number | string | null | undefined): string {
  const n = Number(h ?? 0);
  return `${n.toLocaleString("de-DE", { maximumFractionDigits: 2 })} h`;
}

/** Medaille für die ersten drei Plätze. */
export function placeBadge(place: number): string {
  return place === 1 ? "🥇" : place === 2 ? "🥈" : place === 3 ? "🥉" : `${place}.`;
}
