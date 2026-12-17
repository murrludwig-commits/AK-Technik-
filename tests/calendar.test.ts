import { describe, expect, it } from "vitest";
import { eventDays, icsEscape, stepDay, viewRange } from "@/lib/calendar";
import { nextStatus, statusLabel } from "@/lib/orders";
import { addDays, berlinDay, isoToBerlinLocal, weekdayMonday } from "@/lib/time";

describe("Kalendertage in deutscher Zeit", () => {
  it("23:30 UTC im Winter ist schon der nächste Tag in Deutschland", () => {
    expect(berlinDay(new Date("2027-01-10T23:30:00Z"))).toBe("2027-01-11");
  });
  it("Umrechnung für Eingabefelder (Sommerzeit)", () => {
    expect(isoToBerlinLocal("2027-07-10T12:00:00Z")).toBe("2027-07-10T14:00");
  });
  it("Tage addieren über Monats- und Zeitumstellungsgrenzen", () => {
    expect(addDays("2027-03-27", 2)).toBe("2027-03-29");
    expect(addDays("2027-01-31", 1)).toBe("2027-02-01");
  });
  it("Montag ist der erste Wochentag", () => {
    expect(weekdayMonday("2027-03-08")).toBe(0);
    expect(weekdayMonday("2027-03-14")).toBe(6);
  });
});

describe("Ansichten", () => {
  it("Monat März 2027: volle Wochen von Mo 1.3. bis So 4.4.", () => {
    expect(viewRange("monat", "2027-03-15")).toEqual({ from: "2027-03-01", to: "2027-04-05" });
  });
  it("Woche beginnt am Montag", () => {
    expect(viewRange("woche", "2027-03-10")).toEqual({ from: "2027-03-08", to: "2027-03-15" });
  });
  it("Monat weiterblättern auch vom 31.", () => {
    expect(stepDay("monat", "2027-01-31", 1)).toBe("2027-02-01");
    expect(stepDay("monat", "2027-01-15", -1)).toBe("2026-12-01");
  });
});

describe("Termine über mehrere Tage", () => {
  it("Termin bis Mitternacht zählt nicht zum Folgetag", () => {
    expect(eventDays({ starts_at: "2027-03-10T17:00:00Z", ends_at: "2027-03-10T23:00:00Z" })).toEqual(["2027-03-10"]);
  });
  it("Ferien über drei Tage", () => {
    expect(eventDays({ starts_at: "2027-03-29T22:00:00Z", ends_at: "2027-04-01T22:00:00Z" })).toEqual(["2027-03-30", "2027-03-31", "2027-04-01"]);
  });
});

describe("Aufträge und Export", () => {
  it("Status-Ablauf", () => {
    expect(nextStatus("neu")).toBe("offen");
    expect(nextStatus("abbau")).toBe("abgeschlossen");
    expect(nextStatus("abgeschlossen")).toBeNull();
    expect(nextStatus("pausiert")).toBeNull();
    expect(statusLabel("laeuft")).toBe("Veranstaltung läuft");
  });
  it("iCal-Text wird maskiert", () => {
    expect(icsEscape("Aula, Bühne; Zeile\n2")).toBe("Aula\\, Bühne\\; Zeile\\n2");
  });
});

import { berlinHour, greeting } from "@/lib/time";

describe("Begrüßung", () => {
  it("05:40 deutscher Zeit ist Morgen (Winter: 04:40 UTC)", () => {
    expect(berlinHour(new Date("2026-12-15T04:40:00Z"))).toBe(5);
    expect(greeting(new Date("2026-12-15T04:40:00Z"))).toBe("Guten Morgen");
  });
  it("Nachmittag und Abend", () => {
    expect(greeting(new Date("2026-12-15T13:00:00Z"))).toBe("Guten Tag");
    expect(greeting(new Date("2026-12-15T19:30:00Z"))).toBe("Guten Abend");
  });
});
