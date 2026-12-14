import { describe, expect, it } from "vitest";
import { MODULES, isActive, navigationModules, plannedModules, type AppModule } from "@/lib/modules";

describe("Modul-Register", () => {
  it("enthält jede Modul-ID und jeden Pfad genau einmal", () => {
    expect(new Set(MODULES.map((m) => m.id)).size).toBe(MODULES.length);
    expect(new Set(MODULES.map((m) => m.href)).size).toBe(MODULES.length);
  });

  it("zeigt in der Navigation nur verfügbare Hauptmodule (keine Buttons ohne Funktion)", () => {
    for (const m of navigationModules()) {
      expect(m.available).toBe(true);
      expect(m.primary).toBe(true);
    }
  });

  it("blendet nicht fertige Module aus der Navigation aus", () => {
    const fake: AppModule[] = [
      { id: "inventar", label: "Inventar", description: "", href: "/inventar", icon: "inventory", phase: 2, available: false, primary: true },
      { id: "dashboard", label: "Dashboard", description: "", href: "/", icon: "dashboard", phase: 0, available: true, primary: true },
    ];
    expect(navigationModules(fake).map((m) => m.id)).toEqual(["dashboard"]);
    expect(plannedModules(fake).map((m) => m.id)).toEqual(["inventar"]);
  });

  it("sortiert geplante Module nach Phase", () => {
    const phases = plannedModules().map((m) => m.phase);
    expect(phases).toEqual([...phases].sort((a, b) => a - b));
  });

  it("in Phase 0 sind genau Dashboard und System verfügbar", () => {
    expect(navigationModules().map((m) => m.id)).toEqual(["dashboard", "system"]);
  });
});

describe("isActive", () => {
  it("markiert / nur auf der Startseite", () => {
    expect(isActive("/", "/")).toBe(true);
    expect(isActive("/", "/system")).toBe(false);
  });
  it("markiert Unterseiten, aber keine Namensvettern", () => {
    expect(isActive("/system", "/system")).toBe(true);
    expect(isActive("/system", "/system/backups")).toBe(true);
    expect(isActive("/system", "/systemfremd")).toBe(false);
  });
});
