import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({ usePathname: () => "/benutzer/rollen", useRouter: () => ({ push }) }));

import { BottomNav } from "@/components/BottomNav";
import { RECENT_STORAGE_KEY, addRecent, isRecentWorthy, pickPinned, quickActionsFor, recentsFor, tabDirection } from "@/lib/nav";

function bar() {
  const nav = screen.getByRole("navigation", { name: "Hauptnavigation" });
  return Array.from(nav.querySelectorAll("a")).map((a) => a.textContent);
}

/** Bildschirmbreite eines kleinen Handys (4 Symbole), sofern ein Test nichts anderes setzt. */
function setWidth(w: number) { Object.defineProperty(window, "innerWidth", { configurable: true, value: w }); }
beforeEach(() => { localStorage.clear(); setWidth(375); });

describe("Untere Leiste", () => {
  it("zeigt Start, Chat, Inventar, Ausweis und „Mehr“", () => {
    render(<BottomNav permissions={["chat.use", "inventory.view"]} isOwner={false} />);
    expect(bar()).toEqual(["Dashboard", "Chat", "Inventar", "Ausweis"]);
    expect(screen.getByRole("button", { name: "Mehr" })).toBeTruthy();
  });

  it("füllt fehlende Plätze mit erlaubten Bereichen auf", () => {
    render(<BottomNav permissions={["inventory.view"]} isOwner={false} />);
    expect(bar()).toEqual(["Dashboard", "Inventar", "Ausweis", "Erinnerungen"]);
  });

  it("zeigt die übrigen Bereiche im Mehr-Blatt und markiert die aktive Seite", () => {
    render(<BottomNav permissions={["users.view"]} isOwner={false} />);
    expect(bar()).toEqual(["Dashboard", "Ausweis", "Erinnerungen", "Benutzer"]);
    expect(screen.getByRole("link", { name: "Benutzer" })).toHaveAttribute("aria-current", "page");
    fireEvent.click(screen.getByRole("button", { name: "Mehr" }));
    const sheet = screen.getByRole("dialog", { name: "Alle Bereiche" });
    expect(Array.from(sheet.querySelectorAll("a")).map((a) => a.textContent)).toEqual(["Profil", "Umfragen", "Galerie", "Stunden"]);
    // Während das Blatt offen ist, steht die Markierung bei „Mehr“
    expect(screen.getByRole("button", { name: "Schließen" })).toHaveAttribute("aria-expanded", "true");
  });

  it("dem Owner stehen alle Bereiche zur Verfügung", () => {
    render(<BottomNav permissions={[]} isOwner />);
    fireEvent.click(screen.getByRole("button", { name: "Mehr" }));
    const sheet = screen.getByRole("dialog", { name: "Alle Bereiche" });
    expect(Array.from(sheet.querySelectorAll("a")).map((a) => a.textContent)).toEqual(["Aufträge", "Kalender", "Aufgaben", "Erinnerungen", "Dateien", "Vorlagen", "Statistiken", "Benutzer", "Freischaltungen", "System", "Profil", "Anrufe", "Umfragen", "Galerie", "Stunden"]);
  });

  it("speichert eine eigene Auswahl", () => {
    render(<BottomNav permissions={[]} isOwner />);
    fireEvent.click(screen.getByRole("button", { name: "Mehr" }));
    fireEvent.click(screen.getByRole("button", { name: "Leiste anpassen" }));
    for (const n of ["Chat", "Inventar", "Ausweis"]) fireEvent.click(screen.getByRole("button", { name: n, pressed: true }));
    for (const n of ["Aufträge", "Kalender", "Aufgaben"]) fireEvent.click(screen.getByRole("button", { name: n }));
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    expect(bar()).toEqual(["Dashboard", "Aufträge", "Kalender", "Aufgaben"]);
    expect(JSON.parse(localStorage.getItem("akt-leiste")!)).toEqual(["dashboard", "auftraege", "kalender", "aufgaben"]);
  });

  it("zeigt auf Tablet/PC automatisch mehr Symbole", () => {
    setWidth(1440);
    render(<BottomNav permissions={[]} isOwner />);
    const nav = screen.getByRole("navigation", { name: "Hauptnavigation" });
    expect(nav.querySelectorAll("a").length).toBe(8);
  });

  it("übernimmt die selbst gewählte Anzahl", () => {
    localStorage.setItem("akt-leiste-anzahl", "6");
    render(<BottomNav permissions={[]} isOwner />);
    const nav = screen.getByRole("navigation", { name: "Hauptnavigation" });
    expect(nav.querySelectorAll("a").length).toBe(6);
  });
});

describe("Auswahl-Logik", () => {
  it("ignoriert nicht erlaubte und doppelte Einträge", () => {
    expect(pickPinned(["dashboard", "chat", "ausweise", "profil"], ["system", "chat", "chat"])).toEqual(["chat", "dashboard", "ausweise", "profil"]);
  });
});

describe("Leiste – Zähler", () => {
  it("zeigt ungelesene Benachrichtigungen am Chat", () => {
    render(<BottomNav permissions={["chat.use"]} isOwner={false} badges={{ chat: 3 }} />);
    expect(screen.getByLabelText("3 ungelesen")).toBeTruthy();
  });
});

describe("Schnellmenü", () => {
  it("öffnet per Rechtsklick/Kontextmenü mit erlaubten Aktionen und zuletzt geöffneten Seiten", () => {
    localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify([{ href: "/inventar/abc", title: "Mischpult X32" }]));
    render(<BottomNav permissions={["inventory.view"]} isOwner={false} />);
    const nav = screen.getByRole("navigation", { name: "Hauptnavigation" });
    fireEvent.contextMenu(nav.querySelector('[data-tab="inventar"]')!);
    const menu = screen.getByRole("menu", { name: "Schnellmenü Inventar" });
    const items = Array.from(menu.querySelectorAll("a")).map((a) => [a.textContent, a.getAttribute("href")]);
    expect(items).toEqual([
      ["Mischpult X32", "/inventar/abc"],
      ["Inventar öffnen", "/inventar"],
      ["Scannen", "/inventar/scan"],
    ]);
  });

  it("öffnet nach langem Drücken und schluckt den folgenden Klick", () => {
    vi.useFakeTimers();
    render(<BottomNav permissions={["chat.use"]} isOwner={false} />);
    const nav = screen.getByRole("navigation", { name: "Hauptnavigation" });
    const tab = nav.querySelector('[data-tab="chat"]')!;
    fireEvent.pointerDown(tab, { clientX: 10, clientY: 10, pointerType: "touch" });
    act(() => { vi.advanceTimersByTime(500); });
    fireEvent.pointerUp(tab);
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    tab.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(screen.getByRole("menu", { name: "Schnellmenü Chat" })).toBeTruthy();
    vi.useRealTimers();
  });

  it("kurzes Antippen öffnet kein Menü", () => {
    vi.useFakeTimers();
    render(<BottomNav permissions={["chat.use"]} isOwner={false} />);
    const tab = screen.getByRole("navigation", { name: "Hauptnavigation" }).querySelector('[data-tab="chat"]')!;
    fireEvent.pointerDown(tab, { clientX: 10, clientY: 10, pointerType: "touch" });
    vi.advanceTimersByTime(150);
    fireEvent.pointerUp(tab);
    act(() => { vi.advanceTimersByTime(600); });
    expect(screen.queryByRole("menu")).toBeNull();
    vi.useRealTimers();
  });
});

describe("Schnellmenü-Logik", () => {
  it("zeigt Aktionen nur mit Recht", () => {
    expect(quickActionsFor("auftraege", () => false)).toEqual([]);
    expect(quickActionsFor("auftraege", (p) => p === "orders.create").map((a) => a.href)).toEqual(["/auftraege/neu"]);
    expect(quickActionsFor("unbekannt", () => true)).toEqual([]);
  });

  it("merkt nur Detailseiten, keine Formulare", () => {
    expect(isRecentWorthy("/auftraege/123", "/auftraege")).toBe(true);
    expect(isRecentWorthy("/auftraege", "/auftraege")).toBe(false);
    expect(isRecentWorthy("/auftraege/neu", "/auftraege")).toBe(false);
    expect(isRecentWorthy("/auftraege/1/bearbeiten", "/auftraege")).toBe(false);
    expect(isRecentWorthy("/inventar/scan", "/inventar")).toBe(false);
    expect(isRecentWorthy("/auftraegexy/1", "/auftraege")).toBe(false);
  });

  it("hält pro Bereich höchstens 3 Einträge, neueste zuerst, ohne Doppelte", () => {
    let list = [] as { href: string; title: string }[];
    for (const n of [1, 2, 3, 4, 2]) list = addRecent(list, { href: `/auftraege/${n}`, title: `A${n}` }, "/auftraege");
    list = addRecent(list, { href: "/inventar/x", title: "Gerät" }, "/inventar");
    expect(recentsFor(list, "/auftraege").map((e) => e.title)).toEqual(["A2", "A4", "A3"]);
    expect(recentsFor(list, "/inventar").map((e) => e.title)).toEqual(["Gerät"]);
    expect(addRecent(list, { href: "/auftraege/9", title: "   " }, "/auftraege")).toBe(list);
  });

  it("bestimmt die Wischrichtung", () => {
    expect(tabDirection(0, 2)).toEqual(["tab-vor"]);
    expect(tabDirection(3, 1)).toEqual(["tab-zurueck"]);
    expect(tabDirection(1, 1)).toBeUndefined();
    expect(tabDirection(-1, 1)).toBeUndefined();
  });
});
