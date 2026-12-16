import { describe, expect, it } from "vitest";
import { needsClass } from "@/lib/class-check";

describe("Pflichtangabe Klasse", () => {
  it("fragt ohne Angabe nach", () => {
    expect(needsClass({ person_type: null, class_level: null })).toBe(true);
    expect(needsClass({ person_type: "schueler", class_level: null })).toBe(true);
  });
  it("lässt Schüler mit Klasse und Lehrer durch", () => {
    expect(needsClass({ person_type: "schueler", class_level: 7 })).toBe(false);
    expect(needsClass({ person_type: null, class_level: 8 })).toBe(false);
    expect(needsClass({ person_type: "lehrer", class_level: null })).toBe(false);
  });
});
