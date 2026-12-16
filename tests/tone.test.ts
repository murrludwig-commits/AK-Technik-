import { describe, expect, it } from "vitest";
import { applyTone, toneFor } from "@/lib/commands/tone";

describe("Tonlage von AK Info", () => {
  it("wählt die Tonlage nach Lehrer/Schüler", () => {
    expect(toneFor("schueler")).toBe("locker");
    expect(toneFor("lehrer")).toBe("ausfuehrlich");
    expect(toneFor(null)).toBe("knapp");
  });
  it("Schüler bekommen Emojis, Lehrer mehr Erklärung, sonst unverändert", () => {
    const t = "Ich habe Folgendes verstanden. Soll ich es so anlegen?";
    expect(applyTone(t, "locker")).toContain("👍");
    expect(applyTone(t, "ausfuehrlich")).toContain("Bestätigen");
    expect(applyTone(t, "knapp")).toBe(t);
    expect(applyTone("Notiert. Bisher weiß ich:", "locker")).toBe("Notiert ✍️ Bisher weiß ich:");
  });
});
