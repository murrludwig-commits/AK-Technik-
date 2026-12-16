import { describe, expect, it } from "vitest";
import { REQUEST_STATUS, daysLabel } from "@/lib/privacy";

describe("Datenschutz-Anzeige", () => {
  it("zeigt Fristen verständlich an", () => {
    expect(daysLabel(730)).toBe("2 Jahre");
    expect(daysLabel(365)).toBe("1 Jahr");
    expect(daysLabel(183)).toBe("6 Monate");
    expect(daysLabel(90)).toBe("3 Monate");
    expect(daysLabel(30)).toBe("1 Monat");
    expect(daysLabel(45)).toBe("45 Tage");
  });
  it("kennt alle Antragsstatus der Datenbank", () => {
    expect(Object.keys(REQUEST_STATUS).sort()).toEqual(["abgelehnt", "ausgefuehrt", "offen", "zurueckgezogen"]);
  });
});
