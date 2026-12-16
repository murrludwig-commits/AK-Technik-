/** Welche Bereiche stehen fest in der unteren Leiste? (Rest unter „Mehr“) */
export const NAV_SLOTS = 4;
export const DEFAULT_PINNED = ["dashboard", "chat", "inventar", "ausweise"];
export const NAV_STORAGE_KEY = "akt-leiste";

// ---------------- Anzahl der Symbole ----------------
export const MIN_SLOTS = 3;
export const MAX_SLOTS = 8;
export const NAV_COUNT_KEY = "akt-leiste-anzahl";
export type SlotSetting = "auto" | number;

/** Passend zum Gerät (Bildschirmbreite in CSS-Pixeln): kleines Handy 4, großes Handy 5, Tablet 6, PC 8. */
export function autoSlots(width: number): number {
  if (width < 390) return 4;
  if (width < 600) return 5;
  if (width < 1024) return 6;
  return 8;
}

export function parseSlotSetting(raw: string | null): SlotSetting {
  const n = Number(raw);
  return Number.isInteger(n) && n >= MIN_SLOTS && n <= MAX_SLOTS ? n : "auto";
}

/** Wirksame Anzahl fester Symbole (nie mehr als es Bereiche gibt). */
export function resolveSlots(setting: SlotSetting, width: number, available: number): number {
  const wanted = setting === "auto" ? autoSlots(width) : setting;
  return Math.max(1, Math.min(wanted, MAX_SLOTS, available));
}

/**
 * Feste Symbole: gespeicherte Wahl (nur erlaubte Bereiche), sonst Standard;
 * fehlende Plätze werden in Menü-Reihenfolge aufgefüllt.
 */
export function pickPinned(allowed: string[], saved: string[] | null, slots: number = NAV_SLOTS): string[] {
  const ok = (id: string) => allowed.includes(id);
  const base = (saved && saved.length ? saved : DEFAULT_PINNED).filter(ok);
  const out = [...new Set(base)].slice(0, slots);
  for (const id of allowed) {
    if (out.length >= slots) break;
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

export function parseSaved(raw: string | null): string[] | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, MAX_SLOTS) : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Schnellmenü (Symbol gedrückt halten): zuletzt geöffnet + feste Aktionen
// ---------------------------------------------------------------------------

export const RECENT_STORAGE_KEY = "akt-zuletzt";
export const RECENT_PER_AREA = 3;

/** `create`: legt etwas Neues an (Plus-Symbol), sonst Pfeil. */
export type QuickAction = { label: string; href: string; permission?: string; create?: boolean };

/** Nur echte Seiten; ohne das nötige Recht erscheint die Aktion nicht. */
export const QUICK_ACTIONS: Record<string, QuickAction[]> = {
  dashboard: [
    { label: "Benachrichtigungen", href: "/benachrichtigungen" },
    { label: "Erinnerungen", href: "/erinnerungen" },
  ],
  chat: [
    { label: "Einzelchat starten", href: "/chat#h-direct", permission: "chat.use", create: true },
    { label: "Neue Gruppe", href: "/chat#h-group", permission: "chat.use", create: true },
  ],
  inventar: [
    { label: "Scannen", href: "/inventar/scan", permission: "inventory.view" },
    { label: "Gerät hinzufügen", href: "/inventar/neu", permission: "inventory.edit", create: true },
  ],
  ausweise: [
    { label: "Ausweise prüfen", href: "/ausweis/pruefen", permission: "badges.manage" },
    { label: "Besucherausweis ausstellen", href: "/ausweis/verwaltung#besucher", permission: "badges.manage", create: true },
    { label: "Ausweise verwalten", href: "/ausweis/verwaltung", permission: "badges.manage" },
    { label: "Scanprotokoll", href: "/ausweis/protokoll", permission: "badges.manage" },
  ],
  auftraege: [
    { label: "Neuer Auftrag", href: "/auftraege/neu", permission: "orders.create", create: true },
    { label: "Aus Vorlage anlegen", href: "/vorlagen?verwendung=auftrag", permission: "templates.use" },
  ],
  vorlagen: [
    { label: "Neue Vorlage", href: "/vorlagen/neu", permission: "templates.use", create: true },
    { label: "Favoriten", href: "/vorlagen?bereich=favoriten", permission: "templates.use" },
  ],
  kalender: [{ label: "Neuer Termin", href: "/kalender/neu", permission: "calendar.edit", create: true }],
  aufgaben: [
    { label: "Neue Aufgabe", href: "/aufgaben/neu", permission: "tasks.manage", create: true },
    { label: "Teams", href: "/aufgaben/teams", permission: "tasks.view" },
  ],
  benutzer: [
    { label: "Einladungen", href: "/benutzer/einladungen", permission: "users.invite" },
    { label: "Rollen und Rechte", href: "/benutzer/rollen", permission: "roles.manage" },
  ],
};

export function quickActionsFor(moduleId: string, can: (permission: string) => boolean): QuickAction[] {
  return (QUICK_ACTIONS[moduleId] ?? []).filter((a) => !a.permission || can(a.permission));
}

export type RecentEntry = { href: string; title: string };

/** Unterseiten, die als „zuletzt geöffnet“ taugen: Detailseiten, keine Formulare zum Anlegen. */
export function isRecentWorthy(path: string, areaHref: string): boolean {
  if (areaHref === "/" || !path.startsWith(areaHref + "/")) return false;
  const rest = path.slice(areaHref.length + 1);
  return rest !== "" && !/(^|\/)(neu|bearbeiten|scan)$/.test(rest);
}

/** Neuen Eintrag vorne einfügen, Doppelte entfernen, pro Bereich begrenzen. */
export function addRecent(list: RecentEntry[], entry: RecentEntry, areaHref: string, max = RECENT_PER_AREA): RecentEntry[] {
  const title = entry.title.trim().slice(0, 80);
  if (!title) return list;
  const next = [{ href: entry.href, title }, ...list.filter((e) => e.href !== entry.href)];
  let inArea = 0;
  return next.filter((e) => !e.href.startsWith(areaHref + "/") || ++inArea <= max).slice(0, 40);
}

export function recentsFor(list: RecentEntry[], areaHref: string): RecentEntry[] {
  return list.filter((e) => e.href.startsWith(areaHref + "/")).slice(0, RECENT_PER_AREA);
}

export function parseRecents(raw: string | null): RecentEntry[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v)
      ? v.filter((e): e is RecentEntry => e && typeof e.href === "string" && typeof e.title === "string" && e.href.startsWith("/")).slice(0, 40)
      : [];
  } catch {
    return [];
  }
}

/** Richtung für den Seitenwechsel zwischen zwei Leisten-Plätzen. */
export function tabDirection(from: number, to: number): string[] | undefined {
  if (from < 0 || to < 0 || from === to) return undefined;
  return [to > from ? "tab-vor" : "tab-zurueck"];
}
