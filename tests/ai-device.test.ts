// @vitest-environment node
import { describe, expect, it } from "vitest";
import { commandFrom, detectProvider, recentTurns } from "@/lib/ai/device";
import { mask } from "@/lib/ai/device/secret";

describe("Geräte-KI: Anbieter am Schlüssel erkennen", () => {
  it("Gemini (neu und alt), OpenAI, Claude", () => {
    expect(detectProvider("AQ.abc")).toBe("gemini");
    expect(detectProvider(" AIzaSyX ")).toBe("gemini");
    expect(detectProvider("sk-proj-123")).toBe("openai");
    expect(detectProvider("sk-ant-api03-xyz")).toBe("anthropic");
    expect(detectProvider("hallo")).toBeNull();
  });
  it("zeigt nie den ganzen Schlüssel", () => {
    expect(mask("sk-ant-api03-abcdefghijklmnop")).toBe("sk-ant…mnop");
    expect(mask("kurz")).toBe("••••");
  });
});

describe("Geräte-KI: App-Befehl in der Antwort", () => {
  it("erkennt eine einzelne BEFEHL-Zeile", () => {
    expect(commandFrom("BEFEHL: Lege einen Auftrag Konzert am 20.3. um 18 Uhr an")).toBe("Lege einen Auftrag Konzert am 20.3. um 18 Uhr an");
    expect(commandFrom("  befehl:  „Welche Termine haben wir nächste Woche?“ ")).toBe("Welche Termine haben wir nächste Woche?");
    expect(commandFrom("`BEFEHL: Stopp`")).toBe("Stopp");
  });
  it("normale Antworten und erwähnte Befehle lösen nichts aus", () => {
    expect(commandFrom("Gern! Hier ist ein Tipp für das Mischpult.")).toBeNull();
    expect(commandFrom("Erst etwas Text.\nDann mehr.\nBEFEHL: Lege los")).toBeNull();
    expect(commandFrom("BEFEHL: x")).toBeNull();
  });
});

describe("Geräte-KI: Verlauf", () => {
  it("höchstens 20 Einträge, beginnt immer mit der Person, leere fallen weg", () => {
    const turns = Array.from({ length: 30 }, (_, i) => ({ role: (i % 2 ? "assistant" : "user") as "user" | "assistant", text: `t${i}` }));
    const r = recentTurns([{ role: "assistant", text: "" }, ...turns]);
    expect(r.length).toBeLessThanOrEqual(20);
    expect(r[0].role).toBe("user");
    expect(r.at(-1)?.text).toBe("t29");
  });
});
