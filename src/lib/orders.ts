import { customStatus, overrideLabel } from "./status-labels";
/** Auftragsstatus laut Konzept §8.3 – Schlüssel wie in der Datenbank, in Ablaufreihenfolge. */
export const ORDER_STATUS = [
  { key: "neu", label: "Neu", tone: "info" },
  { key: "offen", label: "Offen", tone: "info" },
  { key: "planung", label: "Planung", tone: "info" },
  { key: "freigegeben", label: "Freigegeben", tone: "ok" },
  { key: "in_bearbeitung", label: "In Bearbeitung", tone: "ok" },
  { key: "aufbau", label: "Aufbau", tone: "warn" },
  { key: "laeuft", label: "Veranstaltung läuft", tone: "warn" },
  { key: "abbau", label: "Abbau", tone: "warn" },
  { key: "abgeschlossen", label: "Abgeschlossen", tone: "neutral" },
  { key: "abgebrochen", label: "Abgebrochen", tone: "error" },
  { key: "pausiert", label: "Pausiert", tone: "neutral" },
] as const;

export type OrderStatus = (typeof ORDER_STATUS)[number]["key"];

/** Hauptablauf für die Fortschrittsanzeige (ohne Sonderstatus). */
export const ORDER_FLOW: readonly OrderStatus[] = ["neu", "offen", "planung", "freigegeben", "in_bearbeitung", "aufbau", "laeuft", "abbau", "abgeschlossen"];

export const CLOSED_STATUS: readonly string[] = ["abgeschlossen", "abgebrochen"];

export const PRIORITIES = [
  { key: "niedrig", label: "Niedrig", tone: "neutral" },
  { key: "mittel", label: "Mittel", tone: "info" },
  { key: "hoch", label: "Hoch", tone: "warn" },
  { key: "dringend", label: "Dringend", tone: "error" },
] as const;

export function isOrderStatus(v: string): v is OrderStatus {
  return ORDER_STATUS.some((s) => s.key === v);
}
/** Anzeigename eines Auftragsstatus (eigener Name des Owners hat Vorrang). */
export function statusLabel(k: string): string {
  return overrideLabel("order", k) ?? ORDER_STATUS.find((s) => s.key === k)?.label ?? k;
}
/** Anzeigename mit Zusatzstatus, falls einer gesetzt ist. */
export function orderStatusText(status: string, customId?: string | null): string {
  const c = customStatus(customId);
  return c && c.base === status ? c.label : statusLabel(status);
}
export function statusTone(k: string): string {
  return ORDER_STATUS.find((s) => s.key === k)?.tone ?? "neutral";
}
export function isPriority(v: string): boolean {
  return PRIORITIES.some((p) => p.key === v);
}
export function priorityLabel(k: string): string {
  return PRIORITIES.find((p) => p.key === k)?.label ?? k;
}
export function priorityTone(k: string): string {
  return PRIORITIES.find((p) => p.key === k)?.tone ?? "neutral";
}

/** Nächster Schritt im Hauptablauf (für die Schaltfläche „Weiter zu …“). */
export function nextStatus(current: string): OrderStatus | null {
  const i = ORDER_FLOW.indexOf(current as OrderStatus);
  return i >= 0 && i < ORDER_FLOW.length - 1 ? ORDER_FLOW[i + 1] : null;
}

export const TONE_CLASS: Record<string, string> = { ok: "chip--ok", warn: "chip--warn", error: "chip--error", info: "chip--info", neutral: "chip--neutral" };
