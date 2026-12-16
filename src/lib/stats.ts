import { conditionLabel, csvRow } from "./inventory";
import { statusLabel } from "./orders";
import { taskStatusLabel } from "./tasks";

/** Aktivität einer Person im Zeitraum (aus stats_person). */
export interface PersonStats {
  auftraege_geleitet: number;
  auftraege_dabei: number;
  stunden: number;
  aufgaben_erledigt: number;
  aufgaben_offen: number;
  aufgaben_minuten: number;
  termine_zugesagt: number;
}

export interface NamedCount {
  name: string;
  n: number;
}

export interface MonthRow {
  monat: string;
  auftraege: number;
  abgeschlossen: number;
  neue_mitglieder: number;
  austritte: number;
  anschaffungen_eur: number;
  nachrichten: number;
  aufgaben_erledigt: number;
}

/** Ergebnis von stats_overview (alle Zahlen live aus der Datenbank). */
export interface StatsOverview {
  von: string;
  bis: string;
  erstellt: string;
  personen_erlaubt: boolean;
  mitglieder: {
    aktiv: number; ehemalig: number; wartend: number; gesperrt: number; eingetreten: number; ausgetreten: number;
    nach_rolle: NamedCount[]; nach_klasse: NamedCount[];
  };
  auftraege: {
    im_zeitraum: number; abgeschlossen: number; abgebrochen: number; offen: number; ueberfaellig: number;
    bearbeitung_tage: number | null; nach_status: Record<string, number>; nach_art: NamedCount[]; stunden: number;
  };
  termine: { im_zeitraum: number; abgesagt: number; nach_kalender: NamedCount[] };
  inventar: {
    geraete: number; stueck: number; wert: number; kaufwert: number; defekt: number; vermisst: number; ausgemustert: number;
    ausgeliehen: number; ausleihen_im_zeitraum: number; reparaturen_im_zeitraum: number; reservierungen_im_zeitraum: number;
    nach_kategorie: (NamedCount & { wert: number })[]; nach_zustand: Record<string, number>;
    meist_ausgeliehen: (NamedCount & { nummer: string })[]; meist_reserviert: (NamedCount & { nummer: string })[];
  };
  aufgaben: {
    offen: number; ueberfaellig: number; erledigt_im_zeitraum: number; neu_im_zeitraum: number; minuten: number;
    nach_status: Record<string, number>;
  };
  kommunikation: { nachrichten: number; chats_aktiv: number };
  ki: { anfragen_server: number; anfragen_geraet: number; aktionen: number };
  verlauf: MonthRow[];
  ich: PersonStats;
  personen?: (PersonStats & { id: string; name: string; nummer: string | null })[];
}

export const PERIODS = [
  { key: "monat", label: "Dieser Monat" },
  { key: "vormonat", label: "Letzter Monat" },
  { key: "schuljahr", label: "Dieses Schuljahr" },
  { key: "jahr", label: "Dieses Jahr" },
  { key: "12monate", label: "Letzte 12 Monate" },
  { key: "eigen", label: "Eigener Zeitraum" },
] as const;
export type PeriodKey = (typeof PERIODS)[number]["key"];

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
function lastDay(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * Zeitraum aus der Auswahl. `today` ist das heutige Datum (YYYY-MM-DD, Europe/Berlin).
 * Schuljahr: 1. August bis 31. Juli (passend zum Austrittsstichtag 31. Juli).
 */
export function resolvePeriod(key: string | undefined, today: string, von?: string, bis?: string): { key: PeriodKey; von: string; bis: string } {
  const [y, m] = today.split("-").map(Number);
  switch (key) {
    case "vormonat": {
      const py = m === 1 ? y - 1 : y;
      const pm = m === 1 ? 12 : m - 1;
      return { key, von: iso(py, pm, 1), bis: iso(py, pm, lastDay(py, pm)) };
    }
    case "schuljahr": {
      const start = m >= 8 ? y : y - 1;
      return { key, von: iso(start, 8, 1), bis: iso(start + 1, 7, 31) };
    }
    case "jahr":
      return { key, von: iso(y, 1, 1), bis: iso(y, 12, 31) };
    case "12monate": {
      const sm = m === 12 ? 1 : m + 1;
      const sy = m === 12 ? y : y - 1;
      return { key, von: iso(sy, sm, 1), bis: today };
    }
    case "eigen":
      if (von && bis && ISO.test(von) && ISO.test(bis) && von <= bis) return { key, von, bis };
      return { key: "monat", von: iso(y, m, 1), bis: iso(y, m, lastDay(y, m)) };
    default:
      return { key: "monat", von: iso(y, m, 1), bis: iso(y, m, lastDay(y, m)) };
  }
}

const MONTHS = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const MONTHS_LONG = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

/** „2026-03“ → „Mär 26“ */
export function monthShort(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return `${MONTHS[m - 1]} ${String(y).slice(2)}`;
}

/** „2026-03-01“ → „1. März 2026“ */
export function dateLong(d: string): string {
  const [y, m, day] = d.split("-").map(Number);
  return `${day}. ${MONTHS_LONG[m - 1]} ${y}`;
}

/** Überschrift eines Berichts passend zum Zeitraum (Monats-, Jahres- oder Schuljahresbericht). */
export function reportTitle(von: string, bis: string): string {
  const [vy, vm, vd] = von.split("-").map(Number);
  const [by, bm, bd] = bis.split("-").map(Number);
  if (vy === by && vm === bm && vd === 1 && bd === lastDay(by, bm)) return `Monatsbericht ${MONTHS_LONG[vm - 1]} ${vy}`;
  if (vy === by && vm === 1 && vd === 1 && bm === 12 && bd === 31) return `Jahresbericht ${vy}`;
  if (vm === 8 && vd === 1 && bm === 7 && bd === 31 && by === vy + 1) return `Schuljahresbericht ${vy}/${String(by).slice(2)}`;
  return `Bericht ${dateLong(von)} – ${dateLong(bis)}`;
}

export function hours(minutes: number): string {
  return (minutes / 60).toLocaleString("de-DE", { maximumFractionDigits: 1 });
}

const num = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v).replace(".", ","));

/** Statistik als CSV (Semikolon, für Excel). Personenzeilen nur, wenn sie geliefert wurden. */
export function statsCsv(s: StatsOverview): string {
  const rows: (string | number | null)[][] = [];
  const sec = (title: string) => rows.push([]) && rows.push([title]);
  rows.push(["AK Technik Center – Statistik", `${s.von} bis ${s.bis}`, `erstellt ${s.erstellt.slice(0, 16).replace("T", " ")}`]);

  sec("Mitglieder");
  rows.push(["Aktiv", s.mitglieder.aktiv], ["Ehemalig", s.mitglieder.ehemalig], ["Warten auf Freigabe", s.mitglieder.wartend],
    ["Eingetreten im Zeitraum", s.mitglieder.eingetreten], ["Ausgetreten im Zeitraum", s.mitglieder.ausgetreten]);
  for (const r of s.mitglieder.nach_rolle) rows.push([`Rolle: ${r.name}`, r.n]);

  sec("Aufträge");
  rows.push(["Im Zeitraum", s.auftraege.im_zeitraum], ["Abgeschlossen", s.auftraege.abgeschlossen], ["Abgebrochen", s.auftraege.abgebrochen],
    ["Zurzeit offen", s.auftraege.offen], ["Überfällig", s.auftraege.ueberfaellig],
    ["Ø Bearbeitungszeit (Tage)", num(s.auftraege.bearbeitung_tage)], ["Eingetragene Stunden", num(s.auftraege.stunden)]);
  for (const [k, v] of Object.entries(s.auftraege.nach_status)) rows.push([`Status: ${statusLabel(k)}`, v]);
  for (const r of s.auftraege.nach_art) rows.push([`Art: ${r.name}`, r.n]);

  sec("Termine");
  rows.push(["Im Zeitraum", s.termine.im_zeitraum], ["Abgesagt", s.termine.abgesagt]);

  sec("Inventar");
  rows.push(["Geräte", s.inventar.geraete], ["Stück", s.inventar.stueck], ["Aktueller Wert (€)", num(s.inventar.wert)],
    ["Kaufwert (€)", num(s.inventar.kaufwert)], ["Defekt / Reparatur", s.inventar.defekt], ["Vermisst", s.inventar.vermisst],
    ["Ausgeliehen (jetzt)", s.inventar.ausgeliehen], ["Ausleihen im Zeitraum", s.inventar.ausleihen_im_zeitraum],
    ["Reparaturen im Zeitraum", s.inventar.reparaturen_im_zeitraum], ["Reservierungen im Zeitraum", s.inventar.reservierungen_im_zeitraum]);
  for (const r of s.inventar.nach_kategorie) rows.push([`Kategorie: ${r.name}`, r.n, num(r.wert)]);
  for (const [k, v] of Object.entries(s.inventar.nach_zustand)) rows.push([`Zustand: ${conditionLabel(k)}`, v]);

  sec("Aufgaben");
  rows.push(["Offen", s.aufgaben.offen], ["Überfällig", s.aufgaben.ueberfaellig], ["Erledigt im Zeitraum", s.aufgaben.erledigt_im_zeitraum],
    ["Neu im Zeitraum", s.aufgaben.neu_im_zeitraum], ["Erfasste Stunden", hours(s.aufgaben.minuten)]);
  for (const [k, v] of Object.entries(s.aufgaben.nach_status)) rows.push([`Status: ${taskStatusLabel(k)}`, v]);

  sec("Kommunikation und KI");
  rows.push(["Nachrichten", s.kommunikation.nachrichten], ["Aktive Chats", s.kommunikation.chats_aktiv],
    ["KI-Anfragen (Server)", s.ki.anfragen_server], ["KI-Antworten (eigener Schlüssel)", s.ki.anfragen_geraet], ["Ausgeführte KI-Aktionen", s.ki.aktionen]);

  sec("Verlauf pro Monat");
  rows.push(["Monat", "Aufträge", "Abgeschlossen", "Neue Mitglieder", "Austritte", "Anschaffungen (€)", "Nachrichten", "Aufgaben erledigt"]);
  for (const m of s.verlauf) rows.push([m.monat, m.auftraege, m.abgeschlossen, m.neue_mitglieder, m.austritte, num(m.anschaffungen_eur), m.nachrichten, m.aufgaben_erledigt]);

  if (s.personen) {
    sec("Mitglieder im Einzelnen");
    rows.push(["Name", "Mitgliedsnummer", "Aufträge geleitet", "Aufträge dabei", "Stunden (Aufträge)", "Aufgaben erledigt", "Aufgaben offen", "Stunden (Aufgaben)", "Termine zugesagt"]);
    for (const p of s.personen) {
      rows.push([p.name, p.nummer, p.auftraege_geleitet, p.auftraege_dabei, num(p.stunden), p.aufgaben_erledigt, p.aufgaben_offen, hours(p.aufgaben_minuten), p.termine_zugesagt]);
    }
  }
  return "﻿" + rows.map((r) => csvRow(r)).join("\r\n");
}
