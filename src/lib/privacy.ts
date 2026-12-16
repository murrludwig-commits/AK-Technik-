/** Datenschutz: Anzeigehilfen (Phase 10). */

export const REQUEST_STATUS: Record<string, string> = {
  offen: "Offen – wird geprüft",
  abgelehnt: "Abgelehnt",
  ausgefuehrt: "Ausgeführt",
  zurueckgezogen: "Zurückgezogen",
};

export function daysLabel(days: number): string {
  if (days % 365 === 0) return `${days / 365} ${days === 365 ? "Jahr" : "Jahre"}`;
  if (days >= 180 && Math.abs(days - Math.round(days / 30.5) * 30.5) < 3) return `${Math.round(days / 30.5)} Monate`;
  if (days % 30 === 0) return `${days / 30} ${days === 30 ? "Monat" : "Monate"}`;
  return `${days} Tage`;
}
