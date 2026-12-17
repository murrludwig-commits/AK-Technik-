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
  | "vorlagen"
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
  | "benutzer"
  | "freischaltungen"
  | "profil"
  | "telefonie"
  | "erinnerungen"
  | "stunden"
  | "galerie"
  | "umfragen";

export type IconName =
  | "bell"
  | "templates"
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
  | "phone"
  | "users"
  | "mail"
  | "clock"
  | "image"
  | "poll"
  | "user";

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
  /** Benötigtes Recht (ohne Angabe: alle angemeldeten Benutzer) */
  permission?: string;
}

export const MODULES: readonly AppModule[] = [
  { id: "dashboard", label: "Dashboard", description: "Startseite mit Überblick", href: "/", icon: "dashboard", phase: 0, available: true, primary: true },
  { id: "chat", label: "Chat", description: "Chats und Benachrichtigungen", href: "/chat", icon: "chat", phase: 5, available: true, primary: true, permission: "chat.use" },
  { id: "inventar", label: "Inventar", description: "Geräte, Lager, Ausleihe, Scannen", href: "/inventar", icon: "inventory", phase: 2, available: true, primary: true, permission: "inventory.view" },
  { id: "auftraege", label: "Aufträge", description: "Aufträge und Veranstaltungen", href: "/auftraege", icon: "orders", phase: 3, available: true, primary: true, permission: "orders.view" },
  { id: "kalender", label: "Kalender", description: "AK-Technik-, Veranstaltungs- und Schuljahreskalender", href: "/kalender", icon: "calendar", phase: 3, available: true, primary: true, permission: "calendar.view" },
  { id: "aufgaben", label: "Aufgaben", description: "Aufgaben und Teams", href: "/aufgaben", icon: "tasks", phase: 4, available: true, primary: true, permission: "tasks.view" },
  { id: "erinnerungen", label: "Erinnerungen", description: "Erinnerungen an Termine und Aufträge", href: "/erinnerungen", icon: "bell", phase: 5, available: true, primary: true },
  { id: "dateien", label: "Dateien", description: "Dateien, Dokumente und Vorlagen", href: "/dateien", icon: "files", phase: 6, available: true, primary: true, permission: "files.use" },
  { id: "vorlagen", label: "Vorlagen", description: "Auftrags-, Checklisten-, Nachrichten- und Dokumentvorlagen", href: "/vorlagen", icon: "templates", phase: 6, available: true, primary: true, permission: "templates.use" },
  { id: "statistik", label: "Statistiken", description: "Auswertungen und Berichte", href: "/statistik", icon: "stats", phase: 9, available: true, primary: true, permission: "stats.view" },
  { id: "ausweise", label: "Ausweis", description: "Digitaler Mitarbeiterausweis und Ausweisprüfung", href: "/ausweis", icon: "badge", phase: 7, available: true, primary: true },
  { id: "benutzer", label: "Benutzer", description: "Benutzer, Rollen, Rechte und Einladungen", href: "/benutzer", icon: "users", phase: 1, available: true, primary: true, permission: "users.view" },
  { id: "freischaltungen", label: "Freischaltungen", description: "E-Mail vorab freischalten: Rolle und Lehrer/Schüler hinterlegen", href: "/freischaltungen", icon: "mail", phase: 1, available: true, primary: true, permission: "users.invite" },
  { id: "system", label: "System", description: "Systemstatus und Protokolle", href: "/system", icon: "shield", phase: 0, available: true, primary: true, permission: "system.view" },
  { id: "profil", label: "Profil", description: "Eigene Daten, Passwort, Abmelden", href: "/profil", icon: "user", phase: 1, available: true, primary: true },
  { id: "ki", label: "AK Info", description: "KI-Assistent (Sprechblase rechts unten)", href: "/ki", icon: "ai", phase: 8, available: true, primary: false, permission: "ai.use" },
  { id: "telefonie", label: "Anrufe", description: "Einzel-, Gruppen- und Videoanrufe, Verlauf und Erreichbarkeit", href: "/anrufe", icon: "phone", phase: 11, available: true, primary: true, permission: "chat.use" },
  { id: "umfragen", label: "Umfragen", description: "Abstimmungen und Terminfindung", href: "/umfragen", icon: "poll", phase: 12, available: true, primary: true },
  { id: "galerie", label: "Galerie", description: "Fotos hochladen, ansehen und öffentlich freigeben", href: "/galerie", icon: "image", phase: 12, available: true, primary: true },
  { id: "stunden", label: "Stunden", description: "Anwesenheit, Stunden und Rangliste", href: "/stunden", icon: "clock", phase: 12, available: true, primary: true },
] as const;

/** Darf ein Benutzer mit diesen Rechten das Modul sehen? */
export function canSee(m: AppModule, can: (permission: string) => boolean): boolean {
  return !m.permission || can(m.permission);
}

/**
 * Module für die untere Navigation: fertig, Hauptmodul und erlaubt.
 * Ohne `can` wird nur nach Verfügbarkeit gefiltert.
 */
export function navigationModules(
  can: (permission: string) => boolean = () => true,
  modules: readonly AppModule[] = MODULES,
): AppModule[] {
  return modules.filter((m) => m.available && m.primary && canSee(m, can));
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
