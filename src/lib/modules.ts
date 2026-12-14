/**
 * Modul-Register des AK Technik Centers.
 *
 * Jedes Hauptmodul aus dem Masterkonzept ist hier genau einmal eingetragen.
 * `available` wird erst auf `true` gesetzt, wenn das Modul wirklich fertig
 * ist (Fahrplan, Grundprinzip 2). Nur verfügbare Module erscheinen in der
 * Navigation – so gibt es keine Buttons ohne Funktion (Konzept, Regel 2).
 */

export type ModuleId =
  | "dashboard"
  | "auftraege"
  | "inventar"
  | "kalender"
  | "aufgaben"
  | "chat"
  | "ki"
  | "ausweise"
  | "dateien"
  | "statistik"
  | "system"
  | "einstellungen"
  | "telefonie";

export type IconName =
  | "dashboard"
  | "orders"
  | "inventory"
  | "calendar"
  | "tasks"
  | "chat"
  | "ai"
  | "badge"
  | "files"
  | "stats"
  | "shield"
  | "settings"
  | "phone";

export interface AppModule {
  id: ModuleId;
  /** Bezeichnung in der Navigation */
  label: string;
  /** Kurze Beschreibung für Übersichten */
  description: string;
  href: string;
  icon: IconName;
  /** Phase laut docs/FAHRPLAN.md */
  phase: number;
  /** Erst `true`, wenn das Modul produktiv nutzbar ist */
  available: boolean;
  /** Platz in der unteren Hauptnavigation (sonst unter „Mehr“) */
  primary: boolean;
}

export const MODULES: readonly AppModule[] = [
  { id: "dashboard", label: "Dashboard", description: "Startseite mit Überblick", href: "/", icon: "dashboard", phase: 0, available: true, primary: true },
  { id: "system", label: "System", description: "Systemstatus und Owner-Systemsteuerung", href: "/system", icon: "shield", phase: 0, available: true, primary: true },
  { id: "einstellungen", label: "Einstellungen", description: "Profil, Sicherheit, Barrierefreiheit", href: "/einstellungen", icon: "settings", phase: 1, available: false, primary: false },
  { id: "inventar", label: "Inventar", description: "Geräte, Lager, Ausleihe, Scannen", href: "/inventar", icon: "inventory", phase: 2, available: false, primary: true },
  { id: "auftraege", label: "Aufträge", description: "Aufträge und Veranstaltungen", href: "/auftraege", icon: "orders", phase: 3, available: false, primary: true },
  { id: "kalender", label: "Kalender", description: "AK-Technik-, Veranstaltungs- und Schuljahreskalender", href: "/kalender", icon: "calendar", phase: 3, available: false, primary: true },
  { id: "aufgaben", label: "Aufgaben", description: "Aufgaben und Teams", href: "/aufgaben", icon: "tasks", phase: 4, available: false, primary: true },
  { id: "chat", label: "Chat", description: "Chats und Benachrichtigungen", href: "/chat", icon: "chat", phase: 5, available: false, primary: true },
  { id: "dateien", label: "Dateien", description: "Dateien, Dokumente und Vorlagen", href: "/dateien", icon: "files", phase: 6, available: false, primary: false },
  { id: "ausweise", label: "Ausweise", description: "Mitarbeiterausweise", href: "/ausweise", icon: "badge", phase: 7, available: false, primary: true },
  { id: "ki", label: "KI", description: "KI-Assistent", href: "/ki", icon: "ai", phase: 8, available: false, primary: true },
  { id: "statistik", label: "Statistiken", description: "Auswertungen und Berichte", href: "/statistik", icon: "stats", phase: 9, available: false, primary: false },
  { id: "telefonie", label: "Telefonie", description: "Einzel-, Gruppen- und Videoanrufe", href: "/telefonie", icon: "phone", phase: 11, available: false, primary: false },
] as const;

/** Module, die in der unteren Navigation angezeigt werden. */
export function navigationModules(modules: readonly AppModule[] = MODULES): AppModule[] {
  return modules.filter((m) => m.available && m.primary);
}

/** Module, die noch in Arbeit sind, sortiert nach Phase. */
export function plannedModules(modules: readonly AppModule[] = MODULES): AppModule[] {
  return modules.filter((m) => !m.available).sort((a, b) => a.phase - b.phase);
}

/** Ist `href` für den aktuellen Pfad aktiv? `/` passt nur exakt. */
export function isActive(href: string, pathname: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(href + "/");
}
