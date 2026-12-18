import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/lib/db";
import { occurrences } from "../src/lib/dates";
import { extractJson } from "../src/lib/ai/providers";
import { buildBackupBytes, parseBackupBytes, verifyBackupBytes, collectAllData, restoreAll } from "../src/lib/backup";
import { blankEvent, createEvent, trashEvents, updateEvent } from "../src/lib/events";
import { undoHistory } from "../src/lib/history";
import { sanitizeDesign } from "../src/lib/ai/poster";
import { blankPoster } from "../src/lib/poster";
import { parseActions } from "../src/lib/ai/assistant";
import { fmtLen, fromCm, toCm } from "../src/lib/floorplan";
import { applyAnalysis } from "../src/lib/ai/floorplan";
import { blankFloorplan } from "../src/lib/floorplan";

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe("Termine", () => {
  it("berechnet wöchentliche Wiederholungen bis zum Enddatum", () => {
    const ev = blankEvent({ date: "2027-01-04", recurrence: { freq: "weekly", interval: 1, until: "2027-01-25" } });
    expect(occurrences(ev, new Date(2027, 0, 1), new Date(2027, 11, 31))).toEqual(["2027-01-04", "2027-01-11", "2027-01-18", "2027-01-25"]);
  });
  it("liefert einmalige Termine nur im Zeitraum", () => {
    const ev = blankEvent({ date: "2027-03-01" });
    expect(occurrences(ev, new Date(2027, 1, 1), new Date(2027, 1, 28))).toEqual([]);
    expect(occurrences(ev, new Date(2027, 2, 1), new Date(2027, 2, 31))).toEqual(["2027-03-01"]);
  });
});

describe("KI-Antworten", () => {
  it("liest JSON auch aus Codeblöcken und Fließtext", () => {
    expect(extractJson<{ a: number }>('Hier: ```json\n{"a": 1}\n``` fertig')).toEqual({ a: 1 });
    expect(extractJson<{ b: string }>('Antwort {"b": "x}y"} Ende')).toEqual({ b: "x}y" });
    expect(() => extractJson("kein json")).toThrow();
  });
  it("verwirft unbekannte Plakatelemente und erfindet keine Bilder", () => {
    const p = blankPoster({ width: 210, height: 297 });
    const r = sanitizeDesign({ background: { type: "solid", color: "#ffffff" }, elements: [{ type: "text", text: "Hallo", x: 10, y: 10, w: 100, h: 20 }, { type: "image", x: 0, y: 0, w: 10, h: 10 }, { type: "virus" }] }, p);
    expect(r.elements).toHaveLength(1);
    expect(r.elements[0].text).toBe("Hallo");
  });
  it("lässt nur bekannte Assistenten-Aktionen und gültige Felder durch", () => {
    const a = parseActions([
      { type: "create_event", data: { name: "Konzert", date: "2027-05-01", start: "19 Uhr", hacker: true } },
      { type: "rm_rf" },
      { type: "delete_event" },
    ]);
    expect(a).toHaveLength(1);
    expect(a[0]).toEqual({ type: "create_event", data: { name: "Konzert", date: "2027-05-01" } });
  });
});

describe("Backups", () => {
  it("sichert und stellt wieder her – auch verschlüsselt", async () => {
    await createEvent({ name: "Sommerfest" });
    const data = await collectAllData();
    const { bytes } = await buildBackupBytes(data, { kind: "manual", label: "Test", password: "geheim123" });
    expect((await verifyBackupBytes(bytes)).ok).toBe(true);
    await expect(parseBackupBytes(bytes)).rejects.toThrow(/verschlüsselt/);
    await expect(parseBackupBytes(bytes, "falsch")).rejects.toThrow(/Passwort/);
    const { data: back } = await parseBackupBytes(bytes, "geheim123");
    expect((back.events as { name: string }[])[0].name).toBe("Sommerfest");
    await db.events.clear();
    await restoreAll(back);
    expect((await db.events.toArray())[0].name).toBe("Sommerfest");
  });
  it("erkennt beschädigte Sicherungen", async () => {
    const { bytes } = await buildBackupBytes({ events: [{ id: "1", name: "x" }] }, { kind: "manual", label: "t" });
    const broken = bytes.slice();
    broken[broken.length - 5] ^= 0xff;
    const v = await verifyBackupBytes(broken);
    expect(v.ok).toBe(false);
    await expect(parseBackupBytes(broken)).rejects.toThrow(/beschädigt/);
  });
});

describe("Verlauf", () => {
  it("macht Änderungen und Löschungen rückgängig", async () => {
    const ev = await createEvent({ name: "Alt" });
    await updateEvent(ev.id, { name: "Neu" }, "ai", "KI-Änderung");
    const h = (await db.history.toArray()).find((x) => x.label === "KI-Änderung")!;
    await undoHistory(h.id);
    expect((await db.events.get(ev.id))!.name).toBe("Alt");
    await trashEvents([ev.id]);
    expect((await db.events.get(ev.id))!.deletedAt).toBeTruthy();
    const del = (await db.history.toArray()).find((x) => x.action === "delete")!;
    await undoHistory(del.id);
    expect((await db.events.get(ev.id))!.deletedAt).toBeFalsy();
  });
});

describe("Grundriss", () => {
  it("rechnet Maßeinheiten um und kennzeichnet Schätzungen", () => {
    expect(fromCm(250, "m")).toBe(2.5);
    expect(fromCm(250, "mm")).toBe(2500);
    expect(toCm(2.5, "m")).toBe(250);
    expect(fmtLen(250, "m", true)).toBe("≈ 2,5 m");
  });
  it("übernimmt KI-Ergebnisse mit Schätzungs-Markierung", () => {
    const plan = blankFloorplan();
    const r = applyAnalysis(plan, { roomName: "Aula", width: 1000, depth: 800, height: 300, sizeEstimated: true, walls: [], rooms: [], objects: [{ id: "o", name: "Bühne", category: "Bühnen", shape: "stage", x: 500, y: 100, z: 0, w: 600, d: 300, h: 80, rotation: 0, color: "#000", layerId: plan.layers[0].id, estimated: true }], observations: "", uncertainties: ["Raumhöhe"], scaleBasis: "Tür" }, "replace");
    expect(r.objects[0].estimated).toBe(true);
    expect(r.objects[0].x).toBe(600);
    expect(r.aiNotes).toMatch(/geschätzt/);
  });
});
