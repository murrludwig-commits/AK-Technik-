import { describe, expect, it } from "vitest";
import { codeFromScan, conditionLabel, csvRow, formatEuro, isCondition } from "@/lib/inventory";
import { withPaths } from "@/lib/inventory-data";
import { berlinLocalToIso } from "@/lib/time";

describe("Scan-Auswertung", () => {
  it("liest die Kennung aus eigenen QR-Links", () => {
    expect(codeFromScan("https://ak.example/inventar/t/a1b2c3d4e5f6a7b8c9")).toBe("a1b2c3d4e5f6a7b8c9");
    expect(codeFromScan("http://localhost:3000/inventar/t/abc123?x=1")).toBe("abc123");
  });
  it("nimmt Inventarnummern aus Barcodes direkt", () => {
    expect(codeFromScan(" INV-00012 ")).toBe("INV-00012");
  });
  it("lehnt fremde Inhalte ab", () => {
    expect(codeFromScan("https://example.com/irgendwas")).toBeNull();
    expect(codeFromScan("")).toBeNull();
    expect(codeFromScan("<script>")).toBeNull();
  });
});

describe("CSV-Export", () => {
  it("maskiert Semikolon, Anführungszeichen und Zeilenumbrüche", () => {
    expect(csvRow(["a;b", 'sagt "hi"', "x\ny", null, 3])).toBe('"a;b";"sagt ""hi""";"x\ny";;3');
  });
  it("entschärft Excel-Formeln", () => {
    expect(csvRow(["=SUMME(A1)", "+49 171", "-5", "@x"])).toBe("'=SUMME(A1);'+49 171;'-5;'@x");
  });
});

describe("Zustände und Beträge", () => {
  it("kennt alle 9 Zustände aus dem Konzept", () => {
    for (const k of ["neu", "hervorragend", "gut", "gebraucht", "beschaedigt", "defekt", "in_reparatur", "ausgemustert", "vermisst"]) {
      expect(isCondition(k)).toBe(true);
    }
    expect(isCondition("kaputt")).toBe(false);
    expect(conditionLabel("in_reparatur")).toBe("In Reparatur");
  });
  it("formatiert Euro deutsch", () => {
    expect(formatEuro(1234.5).replace(/\s/g, " ")).toBe("1.234,50 €");
    expect(formatEuro(null)).toBe("–");
  });
});

describe("Lagerort-Pfade", () => {
  it("baut Pfade und sortiert sie", () => {
    const rows = withPaths([
      { id: "c", parent_id: "b", name: "Fach 2", kind: "fach" },
      { id: "a", parent_id: null, name: "Technikraum", kind: "lager" },
      { id: "b", parent_id: "a", name: "Regal A", kind: "regal" },
    ]);
    expect(rows.map((r) => r.path)).toEqual(["Technikraum", "Technikraum › Regal A", "Technikraum › Regal A › Fach 2"]);
    expect(rows[2].depth).toBe(2);
  });
  it("bricht bei Zyklen ab", () => {
    const rows = withPaths([
      { id: "a", parent_id: "b", name: "A", kind: "lager" },
      { id: "b", parent_id: "a", name: "B", kind: "lager" },
    ]);
    expect(rows).toHaveLength(2);
  });
});

describe("Reservierungszeiten (deutsche Zeit)", () => {
  it("Winterzeit: 14:00 in Deutschland = 13:00 UTC", () => {
    expect(berlinLocalToIso("2027-01-10T14:00")).toBe("2027-01-10T13:00:00.000Z");
  });
  it("Sommerzeit: 14:00 in Deutschland = 12:00 UTC", () => {
    expect(berlinLocalToIso("2027-07-10T14:00")).toBe("2027-07-10T12:00:00.000Z");
  });
  it("lehnt ungültige Eingaben ab", () => {
    expect(berlinLocalToIso("gestern")).toBeNull();
  });
});
