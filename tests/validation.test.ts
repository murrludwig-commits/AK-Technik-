import { describe, expect, it } from "vitest";
import { checkClassLevel, checkEmail, checkPassword, defaultGraduationYear, friendlyError } from "@/lib/validation";
import { isPublicPath } from "@/lib/routes";

describe("Abschlussjahr (wie in der Datenbank)", () => {
  it("Klasse 9 im Dezember 2026 → Austritt Sommer 2027", () => {
    expect(defaultGraduationYear(9, new Date(2026, 11, 14))).toBe(2027);
  });
  it("Klasse 5 im Dezember 2026 → 2031", () => {
    expect(defaultGraduationYear(5, new Date(2026, 11, 14))).toBe(2031);
  });
  it("Schuljahr wechselt am 1. August", () => {
    expect(defaultGraduationYear(9, new Date(2026, 6, 31))).toBe(2026);
    expect(defaultGraduationYear(9, new Date(2026, 7, 1))).toBe(2027);
  });
  it("ohne Klassenstufe kein Abschlussjahr", () => {
    expect(defaultGraduationYear(null)).toBeNull();
  });
});

describe("Eingabeprüfung", () => {
  it("Passwort: Mindestlänge und Wiederholung", () => {
    expect(checkPassword("kurz").ok).toBe(false);
    expect(checkPassword("langespasswort", "anders").ok).toBe(false);
    expect(checkPassword("langespasswort", "langespasswort").ok).toBe(true);
  });
  it("E-Mail wird geprüft und kleingeschrieben", () => {
    expect(checkEmail("Max@Schule.DE")).toEqual({ ok: true, value: "max@schule.de" });
    expect(checkEmail("keine-mail").ok).toBe(false);
  });
  it("Klassenstufe optional, aber im gültigen Bereich", () => {
    expect(checkClassLevel("")).toEqual({ ok: true, value: null });
    expect(checkClassLevel("7")).toEqual({ ok: true, value: 7 });
    expect(checkClassLevel("14").ok).toBe(false);
    expect(checkClassLevel("7.5").ok).toBe(false);
  });
  it("übersetzt Anmeldefehler", () => {
    expect(friendlyError("Invalid login credentials")).toBe("E-Mail oder Passwort ist falsch.");
  });
});

describe("Öffentliche Seiten", () => {
  it("nur Anmeldung, Einrichtung, Einladung und Bestätigung sind ohne Login erreichbar", () => {
    expect(isPublicPath("/anmelden")).toBe(true);
    expect(isPublicPath("/einrichtung")).toBe(true);
    expect(isPublicPath("/einladung/abc")).toBe(true);
    expect(isPublicPath("/auth/confirm")).toBe(true);
    expect(isPublicPath("/aktivieren")).toBe(true);
    expect(isPublicPath("/")).toBe(false);
    expect(isPublicPath("/benutzer")).toBe(false);
    expect(isPublicPath("/anmeldenx")).toBe(false);
    expect(isPublicPath("/freigabe")).toBe(false);
  });
});
