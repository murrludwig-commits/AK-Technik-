import { describe, expect, it } from "vitest";
import { MODULES, canSee, isActive, navigationModules, plannedModules, type AppModule } from "@/lib/modules";

const nobody = () => false;
const everyone = () => true;

describe("Modul-Register", () => {
  it("enthält jede Modul-ID und jeden Pfad genau einmal", () => {
    expect(new Set(MODULES.map((m) => m.id)).size).toBe(MODULES.length);
    expect(new Set(MODULES.map((m) => m.href)).size).toBe(MODULES.length);
  });

  it("zeigt in der Navigation nur verfügbare Hauptmodule (keine Buttons ohne Funktion)", () => {
    for (const m of navigationModules(everyone)) {
      expect(m.available).toBe(true);
      expect(m.primary).toBe(true);
    }
  });

  it("blendet nicht fertige Module aus der Navigation aus", () => {
    const fake: AppModule[] = [
      { id: "inventar", label: "Inventar", description: "", href: "/inventar", icon: "inventory", phase: 2, available: false, primary: true },
      { id: "dashboard", label: "Dashboard", description: "", href: "/", icon: "dashboard", phase: 0, available: true, primary: true },
    ];
    expect(navigationModules(everyone, fake).map((m) => m.id)).toEqual(["dashboard"]);
    expect(plannedModules(fake).map((m) => m.id)).toEqual(["inventar"]);
  });

  it("sortiert geplante Module nach Phase", () => {
    const phases = plannedModules().map((m) => m.phase);
    expect(phases).toEqual([...phases].sort((a, b) => a - b));
  });

  it("zeigt Benutzern ohne Rechte Dashboard, Ausweis und Profil", () => {
    expect(navigationModules(nobody).map((m) => m.id)).toEqual(["dashboard", "erinnerungen", "ausweise", "profil", "umfragen", "galerie", "stunden"]);
  });

  it("zeigt mit allen Rechten Dashboard, Inventar, Benutzer, System und Profil", () => {
    expect(navigationModules(everyone).map((m) => m.id)).toEqual(["dashboard", "chat", "inventar", "auftraege", "kalender", "aufgaben", "erinnerungen", "dateien", "vorlagen", "statistik", "ausweise", "benutzer", "freischaltungen", "system", "profil", "telefonie", "umfragen", "galerie", "stunden"]);
  });

  it("prüft das benötigte Recht eines Moduls", () => {
    const benutzer = MODULES.find((m) => m.id === "benutzer")!;
    expect(canSee(benutzer, (p) => p === "users.view")).toBe(true);
    expect(canSee(benutzer, (p) => p === "users.invite")).toBe(false);
  });
});

describe("isActive", () => {
  it("markiert / nur auf der Startseite", () => {
    expect(isActive("/", "/")).toBe(true);
    expect(isActive("/", "/system")).toBe(false);
  });
  it("markiert Unterseiten, aber keine Namensvettern", () => {
    expect(isActive("/benutzer", "/benutzer/rollen")).toBe(true);
    expect(isActive("/system", "/systemfremd")).toBe(false);
  });
});
