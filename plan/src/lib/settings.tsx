// App-Einstellungen: lokal gespeichert, über einen React-Kontext überall verfügbar.
import { createContext, useCallback, useContext, useEffect, type ReactNode } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db, kvSet } from "./db";
import type { CustomFieldDef, NotificationType, RecentEntry, Unit } from "./types";

export type AITask = "chat" | "poster" | "floorplan" | "documents";
export const AI_TASK_LABEL: Record<AITask, string> = {
  chat: "KI-Assistent (Chat)",
  poster: "Plakatgestaltung",
  floorplan: "Grundriss- und Bildanalyse",
  documents: "Dokumente analysieren und sortieren",
};

export type ProviderKind = "claude-ai" | "anthropic" | "openai" | "gemini" | "openai-compatible";

export interface ProviderConfig {
  id: string;
  kind: ProviderKind;
  label: string;
  model: string;
  baseUrl?: string; // nur für OpenAI-kompatible Anbieter (z. B. lokales Ollama/LM Studio)
  enabled: boolean;
}

export type WidgetId = "areas" | "upcoming" | "favorites" | "recent" | "stats" | "reminders" | "backup";
export const WIDGET_LABEL: Record<WidgetId, string> = {
  areas: "Hauptbereiche",
  upcoming: "Nächste Veranstaltungen",
  favorites: "Favoriten",
  recent: "Zuletzt verwendet",
  stats: "Statistiken",
  reminders: "Fällige Erinnerungen",
  backup: "Backup-Status",
};

export interface NotificationChannelPrefs {
  inApp: boolean;
  browser: boolean;
  email: boolean;
}

export interface AppSettings {
  theme: "auto" | "light" | "dark";
  language: "de";
  modules: { events: boolean; poster: boolean; floorplan: boolean; files: boolean; ai: boolean };
  dashboard: { widget: WidgetId; visible: boolean }[];
  eventView: "list" | "calendar" | "tiles" | "map";
  eventSort: "date-asc" | "date-desc" | "name" | "updated";
  eventCustomFields: CustomFieldDef[];
  unit: Unit;
  shortcuts: Record<string, string>;
  notifications: Record<NotificationType, NotificationChannelPrefs>;
  email: string;
  security: {
    lockEnabled: boolean;
    pinHash?: string;
    pinSalt?: string;
    autoLockMinutes: number;
    biometricCredentialId?: string;
  };
  ai: {
    providers: ProviderConfig[];
    routing: Record<AITask, string>;
    confirmMode: "important" | "all";
    speechOutput: boolean;
  };
  backup: {
    daily: boolean;
    weekly: boolean;
    beforeChanges: boolean;
    onClose: boolean;
    keep: number;
    encrypt: boolean;
    verifyAuto: boolean;
  };
  libraryCategories: string[]; // zusätzliche, eigene Kategorien
}

export const DEFAULT_SHORTCUTS: Record<string, string> = {
  search: "Mod+K",
  newEvent: "Alt+N",
  goDashboard: "Alt+1",
  goEvents: "Alt+2",
  goPoster: "Alt+3",
  goFloorplan: "Alt+4",
  goFiles: "Alt+5",
  goAssistant: "Alt+6",
  lock: "Alt+L",
};

export const SHORTCUT_LABEL: Record<string, string> = {
  search: "Globale Suche öffnen",
  newEvent: "Neue Veranstaltung",
  goDashboard: "Zum Dashboard",
  goEvents: "Zur Veranstaltungsverwaltung",
  goPoster: "Zum Plakatdesigner",
  goFloorplan: "Zum Grundrissplaner",
  goFiles: "Zur Dateiverwaltung",
  goAssistant: "Zum KI-Assistenten",
  lock: "App sperren",
};

const allChannels = (inApp: boolean, browser: boolean): NotificationChannelPrefs => ({ inApp, browser, email: false });

export const DEFAULT_SETTINGS: AppSettings = {
  theme: "auto",
  language: "de",
  modules: { events: true, poster: true, floorplan: true, files: true, ai: true },
  dashboard: (["areas", "upcoming", "reminders", "favorites", "recent", "stats", "backup"] as WidgetId[]).map((w) => ({
    widget: w,
    visible: true,
  })),
  eventView: "list",
  eventSort: "date-asc",
  eventCustomFields: [],
  unit: "cm",
  shortcuts: DEFAULT_SHORTCUTS,
  notifications: {
    event: allChannels(true, true),
    task: allChannels(true, true),
    change: allChannels(true, false),
    ai: allChannels(true, false),
    backup: allChannels(true, false),
    error: allChannels(true, true),
    deadline: allChannels(true, true),
  },
  email: "",
  security: { lockEnabled: false, autoLockMinutes: 10 },
  ai: {
    providers: [
      { id: "claude-ai", kind: "claude-ai", label: "Claude über claude.ai (ohne Schlüssel, nur im Artefakt)", model: "Standard", enabled: true },
      { id: "anthropic", kind: "anthropic", label: "Anthropic Claude", model: "claude-opus-5-5", enabled: true },
      { id: "openai", kind: "openai", label: "OpenAI", model: "gpt-4o", enabled: true },
      { id: "gemini", kind: "gemini", label: "Google Gemini", model: "gemini-2.5-flash", enabled: true },
    ],
    routing: { chat: "claude-ai", poster: "claude-ai", floorplan: "claude-ai", documents: "claude-ai" },
    confirmMode: "important",
    speechOutput: false,
  },
  backup: { daily: true, weekly: true, beforeChanges: true, onClose: true, keep: 20, encrypt: false, verifyAuto: true },
  libraryCategories: [],
};

function merge(stored: Partial<AppSettings> | undefined): AppSettings {
  if (!stored) return DEFAULT_SETTINGS;
  const d = DEFAULT_SETTINGS;
  return {
    ...d,
    ...stored,
    modules: { ...d.modules, ...stored.modules },
    shortcuts: { ...d.shortcuts, ...stored.shortcuts },
    notifications: { ...d.notifications, ...stored.notifications },
    security: { ...d.security, ...stored.security },
    ai: {
      ...d.ai,
      ...stored.ai,
      routing: { ...d.ai.routing, ...stored.ai?.routing },
      providers: stored.ai?.providers?.some((p) => p.kind === "claude-ai") ? stored.ai.providers : [d.ai.providers[0], ...(stored.ai?.providers ?? d.ai.providers.slice(1))],
    },
    backup: { ...d.backup, ...stored.backup },
    dashboard: stored.dashboard?.length ? stored.dashboard : d.dashboard,
  };
}

export async function loadSettings(): Promise<AppSettings> {
  const row = await db.kv.get("settings");
  return merge(row?.value as Partial<AppSettings> | undefined);
}

export async function saveSettings(patch: Partial<AppSettings>): Promise<void> {
  const current = await loadSettings();
  await kvSet("settings", { ...current, ...patch });
}

interface Ctx {
  settings: AppSettings;
  ready: boolean;
  update: (patch: Partial<AppSettings>) => Promise<void>;
}

const SettingsContext = createContext<Ctx>({ settings: DEFAULT_SETTINGS, ready: false, update: async () => {} });

export function SettingsProvider({ children }: { children: ReactNode }) {
  const row = useLiveQuery(() => db.kv.get("settings"), [], null);
  const ready = row !== null;
  const settings = merge((row ?? undefined)?.value as Partial<AppSettings> | undefined);
  const update = useCallback((patch: Partial<AppSettings>) => saveSettings(patch), []);

  // Hell/Dunkel/Automatisch anwenden
  useEffect(() => {
    const root = document.documentElement;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = settings.theme === "dark" || (settings.theme === "auto" && mq.matches);
      root.classList.toggle("dark", dark);
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0b1024" : "#1e1b4b");
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [settings.theme]);

  return <SettingsContext.Provider value={{ settings, ready, update }}>{children}</SettingsContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSettings() {
  return useContext(SettingsContext);
}

// ---------- Zuletzt verwendet ----------
export async function touchRecent(type: RecentEntry["type"], id: string) {
  const row = await db.kv.get("recent");
  const list = ((row?.value as RecentEntry[]) ?? []).filter((r) => !(r.type === type && r.id === id));
  list.unshift({ type, id, at: new Date().toISOString() });
  await kvSet("recent", list.slice(0, 30));
}
