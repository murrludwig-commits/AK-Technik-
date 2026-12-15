// @vitest-environment node
import { describe, expect, it } from "vitest";
import { detectIntent, parseCreate } from "@/lib/commands/parse";
import {
  contentFromForm, exportFileName, exportSections, linesToChecklist, templateNameFrom, toPlainText, toWordHtml, type ExportInput,
} from "@/lib/templates";

const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const form = (v: Record<string, string>) => (k: string) => v[k] ?? "";

describe("Checkliste aus Text", () => {
  it("eine Zeile pro Punkt, ohne Aufzählungszeichen und leere Zeilen", () => {
    expect(linesToChecklist("- Mikros testen\n\n• Batterien\n1. Kabel\n[ ] Bühne\n   ")).toEqual(["Mikros testen", "Batterien", "Kabel", "Bühne"]);
  });
  it("begrenzt Anzahl und Länge", () => {
    const many = Array.from({ length: 150 }, (_, i) => `Punkt ${i}`).join("\n");
    expect(linesToChecklist(many)).toHaveLength(100);
    expect(linesToChecklist("x".repeat(300))[0]).toHaveLength(200);
  });
});

describe("Formular → Inhalt", () => {
  it("Auftragsvorlage: Geräte ohne Doppelte, Zahlen begrenzt", () => {
    const r = contentFromForm("auftrag", form({
      start_time: "18:30", duration_min: "9999", setup_min: "-5", priority: "hoch",
      item_0: U1, qty_0: "4", item_1: U1, qty_1: "2", item_2: U2, qty_2: "",
      checklist: "A\nB", body: "Text",
    }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.content.items).toEqual([{ item_id: U1, qty: 4 }, { item_id: U2, qty: 1 }]);
    expect(r.content.duration_min).toBe(1440);
    expect(r.content.setup_min).toBe(0);
    expect(r.content.priority).toBe("hoch");
    expect(r.content.checklist).toEqual(["A", "B"]);
  });
  it("lehnt falsche Uhrzeit und Geräte-ID ab", () => {
    expect(contentFromForm("auftrag", form({ start_time: "25:00" })).ok).toBe(false);
    expect(contentFromForm("auftrag", form({ item_0: "kein-uuid" })).ok).toBe(false);
  });
  it("andere Arten haben nur Text und Checkliste", () => {
    const r = contentFromForm("checkliste", form({ checklist: "X", start_time: "10:00", item_0: U1 }));
    expect(r).toEqual({ ok: true, content: { checklist: ["X"], body: "" } });
  });
});

describe("Export", () => {
  const input: ExportInput = {
    title: "Schulkonzert <Aula>", typeLabel: "Auftragsvorlage", description: "", kind: "auftrag",
    content: { checklist: ["Mikros & Kabel"], body: "Ablauf", items: [{ item_id: U1, qty: 2 }, { item_id: U2, qty: 1 }], start_time: "18:00", duration_min: 150, setup_min: 60, location: "Aula" },
    itemNames: { [U1]: "Funkmikrofon" },
  };
  it("Abschnitte mit Eckdaten, Geräten und Checkliste", () => {
    const s = exportSections(input);
    expect(s.map((x) => x.heading)).toEqual(["Eckdaten", "Beschreibung", "Geräte", "Checkliste"]);
    expect(s[0].lines).toContain("Dauer: 2 Std. 30 Min.");
    expect(s[0].lines).toContain("Aufbau: 1 Std. vorher");
    expect(s[2].lines).toEqual(["2× Funkmikrofon", "1× Gerät (nicht mehr im Inventar)"]);
  });
  it("Text mit Kästchen, Word-HTML maskiert", () => {
    expect(toPlainText(input)).toContain("[ ] Mikros & Kabel");
    const html = toWordHtml(input);
    expect(html).toContain("Schulkonzert &lt;Aula&gt;");
    expect(html).toContain("Mikros &amp; Kabel");
    expect(html).not.toContain("<Aula>");
  });
  it("Dateiname ohne Sonderzeichen", () => {
    expect(exportFileName("Größe & Übergabe: Bühne", "doc")).toBe("Grosse-Ubergabe-Buhne.doc");
    expect(exportFileName("!!!", "txt")).toBe("vorlage.txt");
  });
});

describe("AK Info: Auftrag aus Vorlage", () => {
  it("erkennt den Vorlagennamen", () => {
    expect(templateNameFrom("Lege einen Auftrag aus Vorlage Schulkonzert am 20.3. an")).toBe("Schulkonzert");
    expect(templateNameFrom("Leg einen Auftrag aus der Vorlage „Sommerfest groß“ am Freitag an")).toBe("Sommerfest groß");
    expect(templateNameFrom("Mach einen Auftrag nach Vorlage Theater um 19 Uhr")).toBe("Theater");
    expect(templateNameFrom("Lege einen Auftrag Frühlingskonzert am 20.3. an")).toBeNull();
  });
  it("wird als Anlegen erkannt, Datum und Uhrzeit kommen aus dem Satz", () => {
    const text = "Lege einen Auftrag aus Vorlage Schulkonzert am 20.3. um 19 Uhr an, dabei sind Mia und Max";
    expect(detectIntent(text, "2027-01-10").kind).toBe("anlegen");
    const p = parseCreate(text, "2027-01-10");
    expect(p.date).toBe("2027-03-20");
    expect(p.start).toBe("19:00");
    expect(p.peopleText).toContain("Mia");
  });
});
