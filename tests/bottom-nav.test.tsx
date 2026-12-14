import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/system" }));

import { BottomNav } from "@/components/BottomNav";

describe("BottomNav", () => {
  it("zeigt nur verfügbare Module und markiert die aktive Seite", () => {
    render(<BottomNav />);
    const nav = screen.getByRole("navigation", { name: "Hauptnavigation" });
    const links = Array.from(nav.querySelectorAll("a")).map((a) => a.textContent);
    expect(links).toEqual(["Dashboard", "System"]);
    expect(screen.getByRole("link", { name: "System" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Dashboard" })).not.toHaveAttribute("aria-current");
  });
});
