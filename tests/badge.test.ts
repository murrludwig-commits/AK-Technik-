import { describe, expect, it } from "vitest";
import { badgeCheckPath, badgeTokenFromScan, badgeValidUntil } from "@/lib/badge";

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
