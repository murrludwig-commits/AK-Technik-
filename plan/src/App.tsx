import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { HashRouter, NavLink, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import {
  Archive,
  Bell,
  Bot,
  CalendarDays,
  DatabaseBackup,
  FolderOpen,
  History,
  LayoutDashboard,
  Lock,
  Maximize,
  Minimize,
  Moon,
  PenTool,
  Search,
  Settings as SettingsIcon,
  Sun,
  SunMoon,
  Trash2,
  Wifi,
  WifiOff,
  Box,
} from "lucide-react";
import { ConfirmProvider, Spinner, Toaster, cx, useOnline } from "./components/ui";
import { SettingsProvider, useSettings } from "./lib/settings";
import { db, requestPersistentStorage } from "./lib/db";
import { comboFromEvent, isTypingTarget } from "./lib/shortcuts";
import { checkReminders, createEvent } from "./lib/events";
import { createBackup, runScheduledBackups } from "./lib/backup";
import { CommandPalette } from "./features/system/CommandPalette";
import { LockScreen } from "./features/system/LockScreen";
import Dashboard from "./features/dashboard/Dashboard";
import EventsPage from "./features/events/EventsPage";
import EventDetail from "./features/events/EventDetail";
import FilesPage from "./features/files/FilesPage";
import NotificationsPage from "./features/system/NotificationsPage";
import HistoryPage from "./features/system/HistoryPage";
import TrashPage from "./features/system/TrashPage";
import BackupPage from "./features/backup/BackupPage";
import SettingsPage from "./features/settings/SettingsPage";
import AssistantPage from "./features/ai/AssistantPage";

// Große Editoren erst bei Bedarf laden (schneller Start auf dem iPad)
const PosterList = lazy(() => import("./features/poster/PosterList"));
const PosterEditor = lazy(() => import("./features/poster/PosterEditor"));
const FloorplanList = lazy(() => import("./features/floorplan/FloorplanList"));
const FloorplanEditor = lazy(() => import("./features/floorplan/FloorplanEditor"));

interface NavItem {
  to: string;
  label: string;
  icon: React.ReactNode;
  module?: "events" | "poster" | "floorplan" | "files" | "ai";
}

const MAIN_NAV: NavItem[] = [
  { to: "/", label: "Dashboard", icon: <LayoutDashboard size={20} /> },
  { to: "/veranstaltungen", label: "Veranstaltungen", icon: <CalendarDays size={20} />, module: "events" },
  { to: "/plakate", label: "Plakatdesigner", icon: <PenTool size={20} />, module: "poster" },
  { to: "/grundrisse", label: "Grundriss & 3D", icon: <Box size={20} />, module: "floorplan" },
  { to: "/dateien", label: "Dateien", icon: <FolderOpen size={20} />, module: "files" },
  { to: "/assistent", label: "KI-Assistent", icon: <Bot size={20} />, module: "ai" },
];

const SYSTEM_NAV: NavItem[] = [
  { to: "/benachrichtigungen", label: "Benachrichtigungen", icon: <Bell size={18} /> },
  { to: "/backup", label: "Backup & Transfer", icon: <DatabaseBackup size={18} /> },
  { to: "/verlauf", label: "Verlauf", icon: <History size={18} /> },
  { to: "/archiv", label: "Archiv", icon: <Archive size={18} />, module: "events" },
  { to: "/papierkorb", label: "Papierkorb", icon: <Trash2 size={18} /> },
  { to: "/einstellungen", label: "Einstellungen", icon: <SettingsIcon size={18} /> },
];

export default function App() {
  return (
    <SettingsProvider>
      <ConfirmProvider>
        <HashRouter>
          <Shell />
        </HashRouter>
        <Toaster />
      </ConfirmProvider>
    </SettingsProvider>
  );
}

function Shell() {
  const { settings, ready, update } = useSettings();
  const navigate = useNavigate();
  const location = useLocation();
  const online = useOnline();
  const [searchOpen, setSearchOpen] = useState(false);
  const [locked, setLocked] = useState<boolean | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const lastActivity = useRef(Date.now());
  const unread = useLiveQuery(() => db.notifications.filter((n) => !n.read).count(), [], 0);

  // Sperre beim Start
  useEffect(() => {
    if (ready && locked === null) setLocked(settings.security.lockEnabled && !!(settings.security.pinHash || settings.security.biometricCredentialId));
  }, [ready, locked, settings.security]);

  // Hintergrundaufgaben: Speicher sichern, Erinnerungen, automatische Backups
  useEffect(() => {
    void requestPersistentStorage();
    void checkReminders();
    const t1 = setInterval(() => void checkReminders(), 30_000);
    const t0 = setTimeout(() => void runScheduledBackups(), 4000);
    const t2 = setInterval(() => void runScheduledBackups(), 60 * 60_000);
    return () => {
      clearInterval(t1);
      clearInterval(t2);
      clearTimeout(t0);
    };
  }, []);

  // Backup beim Schließen/Verlassen (so zuverlässig, wie der Browser es zulässt)
  useEffect(() => {
    if (!settings.backup.onClose) return;
    let lastCloseBackup = 0;
    const onHide = () => {
      if (document.visibilityState !== "hidden") return;
      if (Date.now() - lastCloseBackup < 30 * 60_000) return;
      lastCloseBackup = Date.now();
      void db.history
        .where("at")
        .above(new Date(Date.now() - 30 * 60_000).toISOString())
        .count()
        .then((n) => (n > 0 ? createBackup("close", "Beim Schließen/Verlassen") : null))
        .catch(() => {});
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [settings.backup.onClose]);

  // Automatische Bildschirmsperre bei Inaktivität
  useEffect(() => {
    const touch = () => (lastActivity.current = Date.now());
    const events = ["pointerdown", "keydown", "wheel", "touchstart"];
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const t = setInterval(() => {
      const s = settings.security;
      if (!s.lockEnabled || !(s.pinHash || s.biometricCredentialId) || s.autoLockMinutes <= 0) return;
      if (Date.now() - lastActivity.current > s.autoLockMinutes * 60_000) setLocked(true);
    }, 15_000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, touch));
      clearInterval(t);
    };
  }, [settings.security]);

  useEffect(() => {
    const onFs = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const lockNow = useCallback(() => {
    if (settings.security.lockEnabled && (settings.security.pinHash || settings.security.biometricCredentialId)) setLocked(true);
  }, [settings.security]);

  // Globale Tastenkürzel
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const combo = comboFromEvent(e);
      const sc = settings.shortcuts;
      const typing = isTypingTarget(e.target);
      if (combo === sc.search) {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }
      if (typing) return;
      const go: Record<string, string> = {
        goDashboard: "/",
        goEvents: "/veranstaltungen",
        goPoster: "/plakate",
        goFloorplan: "/grundrisse",
        goFiles: "/dateien",
        goAssistant: "/assistent",
      };
      for (const [action, path] of Object.entries(go)) {
        if (combo === sc[action]) {
          e.preventDefault();
          navigate(path);
          return;
        }
      }
      if (combo === sc.newEvent) {
        e.preventDefault();
        void createEvent({}).then((ev) => navigate(`/veranstaltungen/${ev.id}?neu=1`));
      } else if (combo === sc.lock) {
        e.preventDefault();
        lockNow();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [settings.shortcuts, navigate, lockNow]);

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      /* iPad-Safari: Vollbild über „Zum Home-Bildschirm“ */
    }
  };

  const cycleTheme = () => update({ theme: settings.theme === "auto" ? "light" : settings.theme === "light" ? "dark" : "auto" });

  const visible = (n: NavItem) => !n.module || settings.modules[n.module];
  const editorRoute = /^\/(plakate|grundrisse)\/.+/.test(location.pathname);

  if (!ready || locked === null) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner label="AK Technik Plan wird geladen…" />
      </div>
    );
  }
  if (locked) return <LockScreen onUnlock={() => setLocked(false)} />;

  return (
    <div className="flex h-full">
      {/* Seitenleiste (Tablet quer, PC) */}
      <aside className={cx("no-print hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white/70 backdrop-blur lg:flex dark:border-white/5 dark:bg-navy-900/40", editorRoute && "lg:hidden xl:flex xl:w-56")}>
        <div className="flex items-center gap-3 px-5 pt-5 pb-4 safe-top">
          <img src="./icon.svg" alt="" className="size-9 rounded-xl" />
          <div>
            <div className="text-sm font-semibold leading-tight">AK Technik Plan</div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Veranstaltungsplanung</div>
          </div>
        </div>
        <button onClick={() => setSearchOpen(true)} className="mx-3 mb-3 flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-500 hover:border-brand-400 dark:border-white/10">
          <Search size={16} /> Suchen…
        </button>
        <nav className="scroll-thin flex-1 space-y-0.5 overflow-y-auto px-3">
          {MAIN_NAV.filter(visible).map((n) => (
            <SideLink key={n.to} item={n} />
          ))}
          <div className="px-3 pt-5 pb-1 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">System</div>
          {SYSTEM_NAV.filter(visible).map((n) => (
            <SideLink key={n.to} item={n} badge={n.to === "/benachrichtigungen" ? unread : 0} />
          ))}
        </nav>
        <div className="border-t border-slate-200 p-3 text-xs text-slate-500 dark:border-white/5">
          <span className="inline-flex items-center gap-1.5">
            {online ? <Wifi size={14} className="text-emerald-500" /> : <WifiOff size={14} className="text-amber-500" />}
            {online ? "Online – alle Funktionen" : "Offline – lokale Funktionen"}
          </span>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Kopfzeile */}
        <header className="no-print safe-top sticky top-0 z-30 flex items-center gap-1 border-b border-slate-200 bg-white/80 px-3 py-2 backdrop-blur dark:border-white/5 dark:bg-navy-950/80">
          <NavLink to="/" className={cx("mr-2 flex items-center gap-2 lg:hidden", editorRoute && "lg:flex xl:hidden")}>
            <img src="./icon.svg" alt="" className="size-8 rounded-lg" />
            <span className="hidden text-sm font-semibold sm:inline">AK Technik Plan</span>
          </NavLink>
          <button onClick={() => setSearchOpen(true)} className="flex min-w-0 flex-1 items-center gap-2 rounded-xl px-3 py-2 text-sm text-slate-500 hover:bg-slate-100 md:max-w-md dark:hover:bg-white/5">
            <Search size={16} /> <span className="truncate">Veranstaltungen, Plakate, Grundrisse, Dateien…</span>
          </button>
          <div className="ml-auto flex items-center gap-0.5">
            {!online && (
              <span className="chip mr-1 bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300" title="Externe KI nicht verfügbar">
                <WifiOff size={12} /> Offline
              </span>
            )}
            <button className="icon-btn" onClick={cycleTheme} title={`Design: ${{ auto: "Automatisch", light: "Hell", dark: "Dunkel" }[settings.theme]}`}>
              {settings.theme === "auto" ? <SunMoon size={19} /> : settings.theme === "light" ? <Sun size={19} /> : <Moon size={19} />}
            </button>
            <button className="icon-btn" onClick={toggleFullscreen} title="Vollbild">
              {fullscreen ? <Minimize size={19} /> : <Maximize size={19} />}
            </button>
            <NavLink to="/benachrichtigungen" className="icon-btn relative" title="Benachrichtigungen">
              <Bell size={19} />
              {unread > 0 && <span className="absolute top-1.5 right-1.5 min-w-4 rounded-full bg-brand-600 px-1 text-[10px] leading-4 font-bold text-white">{unread}</span>}
            </NavLink>
            {settings.security.lockEnabled && (
              <button className="icon-btn" onClick={lockNow} title="Sperren">
                <Lock size={19} />
              </button>
            )}
            <NavLink to="/einstellungen" className="icon-btn lg:hidden" title="Einstellungen">
              <SettingsIcon size={19} />
            </NavLink>
          </div>
        </header>

        <main className={cx("min-h-0 flex-1", editorRoute ? "overflow-hidden" : "scroll-thin overflow-y-auto")}>
          <Suspense fallback={<div className="p-8"><Spinner label="Wird geladen…" /></div>}>
            <div className={cx(editorRoute ? "h-full" : "mx-auto max-w-7xl px-4 py-6 pb-28 md:px-8 lg:pb-10")}>
              <Routes>
                <Route path="/" element={<Dashboard onSearch={() => setSearchOpen(true)} />} />
                <Route path="/veranstaltungen" element={<EventsPage />} />
                <Route path="/archiv" element={<EventsPage archive />} />
                <Route path="/veranstaltungen/:id" element={<EventDetail />} />
                <Route path="/plakate" element={<PosterList />} />
                <Route path="/plakate/:id" element={<PosterEditor />} />
                <Route path="/grundrisse" element={<FloorplanList />} />
                <Route path="/grundrisse/:id" element={<FloorplanEditor />} />
                <Route path="/dateien" element={<FilesPage />} />
                <Route path="/assistent" element={<AssistantPage />} />
                <Route path="/benachrichtigungen" element={<NotificationsPage />} />
                <Route path="/backup" element={<BackupPage />} />
                <Route path="/verlauf" element={<HistoryPage />} />
                <Route path="/papierkorb" element={<TrashPage />} />
                <Route path="/einstellungen" element={<SettingsPage />} />
                <Route path="*" element={<div className="card p-8">Seite nicht gefunden.</div>} />
              </Routes>
            </div>
          </Suspense>
        </main>

        {/* Untere Navigation (iPad hochkant, schmale Fenster) */}
        {!editorRoute && (
          <nav className="no-print safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/90 backdrop-blur lg:hidden dark:border-white/5 dark:bg-navy-950/90">
            <div className="mx-auto flex max-w-2xl justify-around px-2 py-1.5">
              {MAIN_NAV.filter(visible).map((n) => (
                <NavLink
                  key={n.to}
                  to={n.to}
                  end={n.to === "/"}
                  className={({ isActive }) =>
                    cx(
                      "flex min-w-14 flex-col items-center gap-0.5 rounded-xl px-2 py-1.5 text-[10px] font-medium",
                      isActive ? "text-brand-600 dark:text-brand-300" : "text-slate-500",
                    )
                  }
                >
                  {n.icon}
                  <span className="max-w-16 truncate">{n.label.split(" ")[0]}</span>
                </NavLink>
              ))}
            </div>
          </nav>
        )}
      </div>

      <CommandPalette open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}

function SideLink({ item, badge = 0 }: { item: NavItem; badge?: number }) {
  return (
    <NavLink
      to={item.to}
      end={item.to === "/"}
      className={({ isActive }) =>
        cx(
          "flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition",
          isActive
            ? "bg-gradient-to-r from-navy-600/10 to-brand-600/10 text-brand-700 dark:from-navy-500/20 dark:to-brand-500/20 dark:text-white"
            : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5",
        )
      }
    >
      <span className="shrink-0">{item.icon}</span>
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      {badge > 0 && <span className="rounded-full bg-brand-600 px-1.5 text-[10px] leading-4 font-bold text-white">{badge}</span>}
    </NavLink>
  );
}
