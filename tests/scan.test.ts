import { describe, expect, it } from "vitest";
import { classifyScan } from "@/lib/scan";

const ORIGIN = "https://ak-technik.vercel.app";
const TOKEN = "0123456789abcdef0123456789abcdef";
const PRINT = "p" + "a".repeat(40);

describe("classifyScan", () => {
  it("erkennt Ausweis-Codes aus der App (Link und reine Kennung)", () => {
    expect(classifyScan(`${ORIGIN}/ausweis/pruefen/${TOKEN}`, ORIGIN)).toEqual({ kind: "ausweis", path: `/ausweis/pruefen/${TOKEN}` });
    expect(classifyScan(TOKEN, ORIGIN)).toEqual({ kind: "ausweis", path: `/ausweis/pruefen/${TOKEN}` });
  });

  it("erkennt gedruckte Karten", () => {
    expect(classifyScan(`${ORIGIN}/ausweis/pruefen/${PRINT}`, ORIGIN)).toEqual({ kind: "ausweis", path: `/ausweis/pruefen/${PRINT}` });
  });

  it("erkennt Geräte (Link, Inventarnummer, Barcode)", () => {
    expect(classifyScan(`${ORIGIN}/inventar/t/abc123XYZ`, ORIGIN)).toEqual({ kind: "geraet", code: "abc123XYZ" });
    expect(classifyScan("INV-00012", ORIGIN)).toEqual({ kind: "geraet", code: "INV-00012" });
    expect(classifyScan("4006381333931", ORIGIN)).toEqual({ kind: "geraet", code: "4006381333931" });
  });

  it("erkennt Besucherausweise und andere App-Links", () => {
    const link = "b".repeat(32);
    expect(classifyScan(`${ORIGIN}/b/${link}`, ORIGIN)).toEqual({ kind: "besucher", path: `/b/${link}` });
    expect(classifyScan(`${ORIGIN}/dateien/datei/123`, ORIGIN)).toEqual({ kind: "app", path: "/dateien/datei/123" });
  });

  it("öffnet keine fremden Seiten", () => {
    expect(classifyScan("https://example.com/inventar/t/abc", ORIGIN)?.kind).toBe("fremd");
    expect(classifyScan(`${ORIGIN}/einstellungen`, ORIGIN)?.kind).toBe("fremd");
    expect(classifyScan("Hallo Welt!", ORIGIN)?.kind).toBe("fremd");
    expect(classifyScan("   ", ORIGIN)).toBeNull();
  });
});
