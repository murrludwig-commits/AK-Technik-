import { describe, expect, it } from "vitest";
import { monthShort, reportTitle, resolvePeriod, statsCsv, type StatsOverview } from "@/lib/stats";

describe("resolvePeriod", () => {
  it("rechnet die festen Zeiträume", () => {
    expect(resolvePeriod("monat", "2026-02-14")).toEqual({ key: "monat", von: "2026-02-01", bis: "2026-02-28" });
    expect(resolvePeriod("vormonat", "2026-01-10")).toEqual({ key: "vormonat", von: "2025-12-01", bis: "2025-12-31" });
    expect(resolvePeriod("jahr", "2026-12-16")).toEqual({ key: "jahr", von: "2026-01-01", bis: "2026-12-31" });
    expect(resolvePeriod("12monate", "2026-12-16")).toEqual({ key: "12monate", von: "2026-01-01", bis: "2026-12-16" });
  });
  it("Schuljahr läuft vom 1. August bis 31. Juli", () => {
    expect(resolvePeriod("schuljahr", "2026-12-16")).toMatchObject({ von: "2026-08-01", bis: "2027-07-31" });
    expect(resolvePeriod("schuljahr", "2027-03-01")).toMatchObject({ von: "2026-08-01", bis: "2027-07-31" });
  });
  it("eigener Zeitraum nur, wenn gültig", () => {
    expect(resolvePeriod("eigen", "2026-12-16", "2026-03-01", "2026-04-15")).toEqual({ key: "eigen", von: "2026-03-01", bis: "2026-04-15" });
    expect(resolvePeriod("eigen", "2026-12-16", "2026-05-01", "2026-04-15").key).toBe("monat");
    expect(resolvePeriod("eigen", "2026-12-16", "x", "y").key).toBe("monat");
    expect(resolvePeriod("unsinn", "2026-12-16").key).toBe("monat");
  });
});

describe("Beschriftungen", () => {
  it("Monat und Berichtstitel", () => {
    expect(monthShort("2026-03")).toBe("Mär 26");
    expect(reportTitle("2026-03-01", "2026-03-31")).toBe("Monatsbericht März 2026");
    expect(reportTitle("2026-01-01", "2026-12-31")).toBe("Jahresbericht 2026");
    expect(reportTitle("2026-08-01", "2027-07-31")).toBe("Schuljahresbericht 2026/27");
    expect(reportTitle("2026-03-05", "2026-03-20")).toContain("Bericht 5. März 2026");
  });
});

const person = { auftraege_geleitet: 1, auftraege_dabei: 2, stunden: 3.5, aufgaben_erledigt: 4, aufgaben_offen: 0, aufgaben_minuten: 90, termine_zugesagt: 1 };
const base: StatsOverview = {
  von: "2026-12-01", bis: "2026-12-31", erstellt: "2026-12-16T10:00:00+00:00", personen_erlaubt: false,
  mitglieder: { aktiv: 5, ehemalig: 1, wartend: 0, gesperrt: 0, eingetreten: 1, ausgetreten: 0, nach_rolle: [{ name: "Mitglied", n: 5 }], nach_klasse: [] },
  auftraege: { im_zeitraum: 2, abgeschlossen: 1, abgebrochen: 0, offen: 1, ueberfaellig: 0, bearbeitung_tage: 2.5, nach_status: { abgeschlossen: 1 }, nach_art: [], stunden: 7 },
  termine: { im_zeitraum: 3, abgesagt: 0, nach_kalender: [] },
  inventar: { geraete: 10, stueck: 12, wert: 1234.5, kaufwert: 2000, defekt: 1, vermisst: 0, ausgemustert: 0, ausgeliehen: 0, ausleihen_im_zeitraum: 2,
    reparaturen_im_zeitraum: 0, reservierungen_im_zeitraum: 1, nach_kategorie: [{ name: "Mikrofone", n: 4, wert: 400 }], nach_zustand: { gut: 10 },
    meist_ausgeliehen: [], meist_reserviert: [] },
  aufgaben: { offen: 2, ueberfaellig: 0, erledigt_im_zeitraum: 3, neu_im_zeitraum: 4, minuten: 120, nach_status: { offen: 2 } },
  kommunikation: { nachrichten: 9, chats_aktiv: 2 },
  ki: { anfragen_server: 0, anfragen_geraet: 1, aktionen: 0 },
  verlauf: [{ monat: "2026-12", auftraege: 2, abgeschlossen: 1, neue_mitglieder: 1, austritte: 0, anschaffungen_eur: 99.9, nachrichten: 9, aufgaben_erledigt: 3 }],
  ich: person,
};

describe("statsCsv", () => {
  it("enthält Kennzahlen mit deutschem Dezimalkomma und Excel-BOM", () => {
    const csv = statsCsv(base);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toContain("Aktueller Wert (€);1234,5");
    expect(csv).toContain("Zustand: Gut;10");
    expect(csv).toContain("2026-12;2;1;1;0;99,9;9;3");
    expect(csv).not.toContain("Mitglieder im Einzelnen");
  });
  it("Personenzeilen nur, wenn die Datenbank sie liefert", () => {
    const csv = statsCsv({ ...base, personen_erlaubt: true, personen: [{ id: "x", name: "Max Muster", nummer: "AKT-0001", ...person }] });
    expect(csv).toContain("Mitglieder im Einzelnen");
    expect(csv).toContain("Max Muster;AKT-0001;1;2;3,5;4;0;1,5;1");
  });
});
