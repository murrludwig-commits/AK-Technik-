import { describe, expect, it } from "vitest";
import { formatHours, periodRange, placeBadge } from "@/lib/hours";

describe("Stunden-Zeiträume", () => {
  it("Schuljahr ab August", () => {
    expect(periodRange("schuljahr", "2026-12-17")).toEqual(["2026-08-01", "2027-07-31"]);
    expect(periodRange("schuljahr", "2027-03-02")).toEqual(["2026-08-01", "2027-07-31"]);
    expect(periodRange("schuljahr", "2027-08-01")).toEqual(["2027-08-01", "2028-07-31"]);
  });
  it("letztes Schuljahr", () => {
    expect(periodRange("vorjahr", "2026-12-17")).toEqual(["2025-08-01", "2026-07-31"]);
  });
  it("Monat inkl. Schaltjahr", () => {
    expect(periodRange("monat", "2028-02-10")).toEqual(["2028-02-01", "2028-02-29"]);
    expect(periodRange("monat", "2026-12-17")).toEqual(["2026-12-01", "2026-12-31"]);
  });
  it("Formatierung und Medaillen", () => {
    expect(formatHours(3.5)).toBe("3,5 h");
    expect(formatHours("12.00")).toBe("12 h");
    expect(placeBadge(1)).toBe("🥇");
    expect(placeBadge(4)).toBe("4.");
  });
});
