import { describe, expect, it } from "vitest";
import { detectIntent, findDate, findLocation, findNeeds, findRange, findTime, matchScore, parseCreate, parseReminder, parseSound } from "@/lib/commands/parse";

// Dienstag, 15.12.2026
const TODAY = "2026-12-15";

describe("Datum", () => {
  it.each([
    ["heute", "2026-12-15"], ["morgen um 8", "2026-12-16"], ["übermorgen", "2026-12-17"], ["Übermorgen Probe", "2026-12-17"],
    ["am Freitag", "2026-12-18"], ["nächsten Dienstag", "2026-12-22"], ["am Dienstag", "2026-12-22"],
    ["am 20.3.", "2027-03-20"], ["am 20.03.2027", "2027-03-20"], ["am 24.12.", "2026-12-24"], ["am 1. März", "2027-03-01"],
    ["20. Dezember", "2026-12-20"], ["in 2 Wochen", "2026-12-29"], ["in drei Tagen", "2026-12-18"],
  ])("%s → %s", (text, expected) => {
    expect(findDate(text, TODAY)?.date).toBe(expected);
  });
  it("erkennt ungültige Daten nicht", () => {
    expect(findDate("am 31.2.", TODAY)).toBeNull();
    expect(findDate("ohne Datum", TODAY)).toBeNull();
  });
});

describe("Uhrzeit", () => {
  it.each([
    ["um 18 Uhr", "18:00", null], ["18:30", "18:30", null], ["um 9.15 Uhr", "09:15", null],
    ["von 14 bis 16 Uhr", "14:00", "16:00"], ["14-16 Uhr", "14:00", "16:00"], ["halb 7", "18:30", null], ["ab 19 Uhr", "19:00", null],
  ])("%s", (text, start, end) => {
    const t = findTime(text);
    expect(t?.start).toBe(start);
    expect(t?.end).toBe(end);
  });
});

describe("Ort, Bedarf, Titel", () => {
  it("findet Orte", () => {
    expect(findLocation("Konzert am Freitag in der Aula um 18 Uhr")).toBe("Aula");
    expect(findLocation("Treffen im Musiksaal")).toBe("Musiksaal");
    expect(findLocation("Probe in Raum 204")).toBe("Raum 204");
    expect(findLocation("Ort: Sporthalle Nord, 18 Uhr")).toBe("Sporthalle Nord");
    expect(findLocation("Treffen am Freitag")).toBeNull();
  });
  it("liest die Bedarfsliste mit Anzahl", () => {
    expect(findNeeds("wir brauchen 4 Mikrofone, zwei Lautsprecher und das Mischpult, dabei sind Mia")).toEqual([
      { qty: 4, name: "Mikrofone" }, { qty: 2, name: "Lautsprecher" }, { qty: 1, name: "Mischpult" },
    ]);
  });
  it("versteht einen ganzen Auftragssatz", () => {
    const p = parseCreate("Lege einen Auftrag Frühlingskonzert am 20.3. um 18 Uhr in der Aula an, wir brauchen 4 Mikrofone und das Mischpult, dabei sind Mia und Max", TODAY);
    expect(p).toMatchObject({ kind: "auftrag", title: "Frühlingskonzert", date: "2027-03-20", start: "18:00", location: "Aula", forAll: false });
    expect(p.needs.map((n) => n.name)).toEqual(["Mikrofone", "Mischpult"]);
    expect(p.peopleText).toBe("Mia und Max");
  });
  it("erkennt Treffen für alle als Termin", () => {
    const p = parseCreate("Trag ein Treffen für alle am Donnerstag um 14 Uhr im Musiksaal ein", TODAY);
    expect(p).toMatchObject({ kind: "termin", eventKind: "besprechung", title: "Treffen", date: "2026-12-17", start: "14:00", location: "Musiksaal", forAll: true });
  });
  it("nimmt Titel in Anführungszeichen", () => {
    expect(parseCreate("Neue Veranstaltung „Tag der offenen Tür“ am 30.1. von 10 bis 14 Uhr", TODAY)).toMatchObject({ title: "Tag der offenen Tür", start: "10:00", end: "14:00" });
  });
});

describe("Absichten", () => {
  it.each([
    ["Hilfe", "hilfe"], ["Was kannst du?", "hilfe"],
    ["Lege einen Auftrag Schulkonzert am Freitag an", "anlegen"], ["Plane eine Probe morgen um 15 Uhr", "anlegen"],
    ["Welche Termine haben wir diese Woche?", "termine"], ["Was steht an?", "termine"], ["Zeig die Aufträge nächste Woche", "auftraege"],
    ["Welche Geräte sind defekt?", "defekt"], ["Was ist kaputt?", "defekt"],
    ["Sind noch Mikrofone frei?", "verfuegbar"], ["Wo ist das Mischpult?", "geraet_suchen"],
    ["Meine Aufgaben", "aufgaben"], ["Zeig meine Erinnerungen", "erinnerungen"], ["Erinnere mich morgen um 8 an die Kabel", "erinnern"],
    ["Was steht in der Anleitung zum Mischpult über Phantomspeisung?", "suchen"], ["Suche nach Kabelbrücke", "suchen"],
    ["Spiel den Gong", "sound"], ["Stopp", "sound"], ["Starte die Uhr", "sound"], ["Tor links", "sound"],
    ["Wie wird das Wetter?", "unbekannt"],
  ])("%s → %s", (text, kind) => {
    expect(detectIntent(text, TODAY).kind).toBe(kind);
  });
  it("liefert Zeitraum und Suchbegriffe", () => {
    expect(detectIntent("Welche Termine haben wir nächste Woche?", TODAY)).toMatchObject({ range: { from: "2026-12-21", to: "2026-12-27" } });
    expect(detectIntent("Sind noch Mikrofone frei?", TODAY)).toMatchObject({ query: "mikrofone" });
    expect(detectIntent("Was steht in der Anleitung zum Mischpult über Phantomspeisung?", TODAY)).toMatchObject({ query: "phantomspeisung mischpult" });
  });
});

describe("Sound und Erinnerung", () => {
  it("Sound-Befehle", () => {
    expect(parseSound("Spiel den Gong")).toEqual({ cmd: "play", name: "gong" });
    expect(parseSound("Spiele Applaus bitte")).toEqual({ cmd: "play", name: "applaus" });
    expect(parseSound("Tor rechts zurücknehmen")).toEqual({ cmd: "goal", side: "b", minus: true });
    expect(parseSound("Spielplan zeigen")).toBeNull();
  });
  it("Erinnerung", () => {
    expect(parseReminder("Erinnere mich morgen um 8 an die Kabel", TODAY)).toEqual({ date: "2026-12-16", time: "08:00", title: "Kabel", audience: "ich" });
    expect(parseReminder("Erinnere alle am Freitag um 7 Uhr an die Generalprobe", TODAY)).toMatchObject({ date: "2026-12-18", time: "07:00", title: "Generalprobe", audience: "alle" });
  });
  it("Zeitraum Standard", () => {
    expect(findRange("Termine", TODAY)).toEqual({ from: TODAY, to: "2026-12-28", label: "in den nächsten 14 Tagen" });
  });
});

describe("Gerätenamen", () => {
  it("findet Plural und Teilwörter", () => {
    expect(matchScore("Mikrofone", "Funkmikrofon Shure SLX")).toBeGreaterThan(0.9);
    expect(matchScore("Mischpult", "Digitalmischpult X32")).toBeGreaterThan(0.9);
    expect(matchScore("Bühnenlicht", "Bühnenlicht LED")).toBe(1);
    expect(matchScore("Lautsprecher", "Mikrofonständer")).toBe(0);
  });
});
