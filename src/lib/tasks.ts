import { customStatus, overrideLabel } from "./status-labels";
/** Aufgabenstatus laut Konzept §16.4 – Schlüssel wie in der Datenbank. */
export const TASK_STATUS = [
  { key: "neu", label: "Neu", tone: "info" },
  { key: "offen", label: "Offen", tone: "info" },
  { key: "angenommen", label: "Angenommen", tone: "info" },
  { key: "in_bearbeitung", label: "In Bearbeitung", tone: "ok" },
  { key: "wartet", label: "Wartet auf Rückmeldung", tone: "warn" },
  { key: "pausiert", label: "Pausiert", tone: "neutral" },
  { key: "erledigt", label: "Erledigt", tone: "ok" },
  { key: "abgebrochen", label: "Abgebrochen", tone: "error" },
] as const;

export type TaskStatus = (typeof TASK_STATUS)[number]["key"];

/** Spalten der Kanban-Ansicht (Sonderstatus werden zugeordnet). */
export const KANBAN_COLUMNS: { key: string; label: string; statuses: string[] }[] = [
  { key: "offen", label: "Offen", statuses: ["neu", "offen"] },
  { key: "angenommen", label: "Angenommen", statuses: ["angenommen"] },
  { key: "in_bearbeitung", label: "In Bearbeitung", statuses: ["in_bearbeitung", "pausiert"] },
  { key: "wartet", label: "Wartet auf Rückmeldung", statuses: ["wartet"] },
  { key: "erledigt", label: "Erledigt", statuses: ["erledigt"] },
];

export const TASK_DONE: readonly string[] = ["erledigt", "abgebrochen"];

export const RECURRENCE = [
  { key: "keine", label: "Einmalig" },
  { key: "woechentlich", label: "Jede Woche" },
  { key: "monatlich", label: "Jeden Monat" },
] as const;

export function isTaskStatus(v: string): v is TaskStatus {
  return TASK_STATUS.some((s) => s.key === v);
}
/** Anzeigename eines Aufgabenstatus (eigener Name des Owners hat Vorrang). */
export function taskStatusLabel(k: string): string {
  return overrideLabel("task", k) ?? TASK_STATUS.find((s) => s.key === k)?.label ?? k;
}
/** Anzeigename mit Zusatzstatus, falls einer gesetzt ist. */
export function taskStatusText(status: string, customId?: string | null): string {
  const c = customStatus(customId);
  return c && c.base === status ? c.label : taskStatusLabel(status);
}
export function taskStatusTone(k: string): string {
  return TASK_STATUS.find((s) => s.key === k)?.tone ?? "neutral";
}

/** Überfällig: Frist vorbei und weder erledigt noch abgebrochen. */
export function isOverdue(t: { due_at: string | null; status: string }, now: number): boolean {
  return Boolean(t.due_at && Date.parse(t.due_at) < now && !TASK_DONE.includes(t.status));
}

/** Kanban-Spalte für einen Status (abgebrochen wird nicht angezeigt). */
export function columnFor(status: string): string | null {
  return KANBAN_COLUMNS.find((c) => c.statuses.includes(status))?.key ?? null;
}

/** Minuten als „2 h 15 min“. */
export function formatMinutes(m: number): string {
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h ? (r ? `${h} h ${r} min` : `${h} h`) : `${r} min`;
}
