import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/benutzer/rollen" }));

import { BottomNav } from "@/components/BottomNav";

function links() {
  const nav = screen.getByRole("navigation", { name: "Hauptnavigation" });
  return Array.from(nav.querySelectorAll("a")).map((a) => a.textContent);
}

describe("BottomNav", () => {
  it("zeigt einem Mitglied Dashboard, Inventar, Ausweis und Profil", () => {
    render(<BottomNav permissions={["inventory.view", "ai.use"]} isOwner={false} />);
    expect(links()).toEqual(["Dashboard", "Inventar", "Ausweis", "Profil"]);
  });

  it("zeigt Benutzerverwaltung nur mit users.view und markiert die aktive Seite", () => {
    render(<BottomNav permissions={["users.view"]} isOwner={false} />);
    expect(links()).toEqual(["Dashboard", "Ausweis", "Benutzer", "Profil"]);
    expect(screen.getByRole("link", { name: "Benutzer" })).toHaveAttribute("aria-current", "page");
  });

  it("zeigt dem Owner alles, auch ohne einzelne Rechte", () => {
    render(<BottomNav permissions={[]} isOwner />);
    expect(links()).toEqual(["Dashboard", "Inventar", "Aufträge", "Kalender", "Aufgaben", "Ausweis", "Benutzer", "System", "Profil"]);
  });
});
