import { describe, expect, it } from "vitest";
import { badgeCheckPath, badgeTokenFromScan, badgeValidUntil, normalizeBadgeNumber, printCheckPath, roleColor, textOn, visitorPath } from "@/lib/badge";

const token = "0123456789abcdef0123456789abcdef";

describe("Ausweis-Code", () => {
  it("liest die Kennung aus dem eigenen Prüf-Link", () => {
    expect(badgeTokenFromScan(`https://ak.example${badgeCheckPath(token)}`)).toBe(token);
    expect(badgeTokenFromScan(token)).toBe(token);
  });
  it("lehnt Inventar-Codes und fremde Inhalte ab", () => {
    expect(badgeTokenFromScan("https://ak.example/inventar/t/abc123")).toBeNull();
    expect(badgeTokenFromScan("https://example.com")).toBeNull();
    expect(badgeTokenFromScan(token.slice(0, 31))).toBeNull();
  });
});

describe("Gültigkeit", () => {
  it("Owner dauerhaft", () => {
    expect(badgeValidUntil({ is_owner: true, graduation_year: 2027, membership_extended_until: null })).toBeNull();
  });
  it("31. Juli des Abschlussjahres", () => {
    expect(badgeValidUntil({ is_owner: false, graduation_year: 2027, membership_extended_until: null })).toBe("2027-07-31");
  });
  it("spätere Verlängerung gewinnt, frühere nicht", () => {
    expect(badgeValidUntil({ is_owner: false, graduation_year: 2027, membership_extended_until: "2027-09-30" })).toBe("2027-09-30");
    expect(badgeValidUntil({ is_owner: false, graduation_year: 2027, membership_extended_until: "2027-01-01" })).toBe("2027-07-31");
  });
});

describe("Gedruckte Karte und Nummern", () => {
  const print = "a".repeat(40);
  it("erkennt den festen Karten-Code (p + 40 Hex)", () => {
    expect(badgeTokenFromScan(`https://ak.example${printCheckPath(print)}`)).toBe(`p${print}`);
    expect(badgeTokenFromScan(`p${print}`)).toBe(`p${print}`);
    expect(badgeTokenFromScan(`p${print.slice(1)}`)).toBeNull();
    expect(badgeTokenFromScan(`x${print}`)).toBeNull();
  });
  it("Besucher-Link", () => {
    expect(visitorPath(token)).toBe(`/b/${token}`);
  });
  it("normalisiert Karten- und Mitgliedsnummern", () => {
    expect(normalizeBadgeNumber("k12")).toBe("K-00012");
    expect(normalizeBadgeNumber(" K-00012 ")).toBe("K-00012");
    expect(normalizeBadgeNumber("akt 7")).toBe("AKT-0007");
    expect(normalizeBadgeNumber("AKT-0123")).toBe("AKT-0123");
    expect(normalizeBadgeNumber("12")).toBeNull();
    expect(normalizeBadgeNumber("K-1234567")).toBeNull();
  });
});

describe("Ausweis-Design", () => {
  it("Farbe je Rolle, eigene Rollen wie Mitglied, Owner hat Vorrang", () => {
    const colors = { owner: "#111111", admin: "#222222", mitglied: "#333333" };
    expect(roleColor(colors, true, "admin")).toBe("#111111");
    expect(roleColor(colors, false, "admin")).toBe("#222222");
    expect(roleColor(colors, false, "techniker")).toBe("#333333");
    expect(roleColor({ admin: "kaputt" }, false, "admin")).toBe("#22d3ee");
  });
  it("lesbare Schrift auf heller und dunkler Farbe", () => {
    expect(textOn("#f5b301")).toBe("#0b1530");
    expect(textOn("#22d3ee")).toBe("#0b1530");
    expect(textOn("#1e3a8a")).toBe("#ffffff");
  });
});
