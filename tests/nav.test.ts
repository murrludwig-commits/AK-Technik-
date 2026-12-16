import { describe, expect, it } from "vitest";
import { autoSlots, parseSlotSetting, pickPinned, resolveSlots } from "@/lib/nav";

describe("Anzahl der Symbole in der Leiste", () => {
  it("richtet sich automatisch nach dem Gerät", () => {
    expect(autoSlots(360)).toBe(4);
    expect(autoSlots(430)).toBe(5);
    expect(autoSlots(820)).toBe(6);
    expect(autoSlots(1440)).toBe(8);
  });
  it("übernimmt eine eigene Wahl von 3 bis 8, sonst automatisch", () => {
    expect(parseSlotSetting("6")).toBe(6);
    expect(parseSlotSetting("2")).toBe("auto");
    expect(parseSlotSetting("12")).toBe("auto");
    expect(parseSlotSetting(null)).toBe("auto");
  });
  it("zeigt nie mehr Symbole, als es Bereiche gibt", () => {
    expect(resolveSlots(8, 400, 5)).toBe(5);
    expect(resolveSlots("auto", 1440, 20)).toBe(8);
    expect(resolveSlots(3, 1440, 20)).toBe(3);
  });
  it("füllt mehr Plätze mit weiteren Bereichen", () => {
    expect(pickPinned(["dashboard", "chat", "inventar", "ausweise", "kalender", "aufgaben"], null, 6)).toHaveLength(6);
  });
});
