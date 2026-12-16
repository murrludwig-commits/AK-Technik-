"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type PointerEvent } from "react";
import { MODULES, isActive, navigationModules } from "@/lib/modules";
import {
  MAX_SLOTS, MIN_SLOTS, NAV_COUNT_KEY, NAV_STORAGE_KEY, RECENT_STORAGE_KEY, addRecent, autoSlots, isRecentWorthy, parseRecents,
  parseSaved, parseSlotSetting, pickPinned, resolveSlots, type SlotSetting,
  quickActionsFor, recentsFor, tabDirection, type QuickAction, type RecentEntry,
} from "@/lib/nav";
import { Icon } from "./Icon";

// Gespeicherte Auswahl (pro Gerät) als externer Speicher – kein Flackern, kein setState im Effekt.
const listeners = new Set<() => void>();
function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => { if (e.key === NAV_STORAGE_KEY || e.key === NAV_COUNT_KEY) cb(); };
  window.addEventListener("storage", onStorage);
  return () => { listeners.delete(cb); window.removeEventListener("storage", onStorage); };
}
function readSaved(): string | null {
  try { return localStorage.getItem(NAV_STORAGE_KEY); } catch { return null; }
}
function writeSaved(ids: string[]) {
  try { localStorage.setItem(NAV_STORAGE_KEY, JSON.stringify(ids)); } catch { /* privat-Modus */ }
  listeners.forEach((l) => l());
}

function readCount(): string | null {
  try { return localStorage.getItem(NAV_COUNT_KEY); } catch { return null; }
}
function writeCount(setting: SlotSetting) {
  try { localStorage.setItem(NAV_COUNT_KEY, String(setting)); } catch { /* privat-Modus */ }
  listeners.forEach((l) => l());
}
// Bildschirmbreite (für die automatische Anzahl der Symbole)
function subscribeWidth(cb: () => void) {
  window.addEventListener("resize", cb);
  return () => window.removeEventListener("resize", cb);
}
const readWidth = () => window.innerWidth;

function readRecents(): RecentEntry[] {
  try { return parseRecents(localStorage.getItem(RECENT_STORAGE_KEY)); } catch { return []; }
}

const LONG_PRESS_MS = 420;
const CLOSE_MS = 190;

type Quick = { id: string; label: string; href: string; x: number; recents: RecentEntry[]; actions: QuickAction[] };

/**
 * Untere Leiste auf allen Geräten: feste Symbole + „Mehr“. Wie viele, richtet sich nach dem Gerät
 * (kleines Handy 4, großes Handy 5, Tablet 6, PC 8) oder nach der eigenen Wahl in „Leiste anpassen“.
 * - Die Kapsel gleitet zum aktiven Symbol und folgt beim Wischen über die Leiste dem Finger.
 * - Gedrückt halten (oder Rechtsklick / Kontextmenü-Taste) öffnet ein Schnellmenü:
 *   zuletzt geöffnete Seiten des Bereichs + feste Aktionen (nur mit Recht).
 * - „Mehr“ öffnet ein Blatt mit allen Bereichen und „Leiste anpassen“.
 */
export function BottomNav({ permissions, isOwner, badges = {} }: { permissions: string[]; isOwner: boolean; badges?: Record<string, number> }) {
  const pathname = usePathname();
  const router = useRouter();
  const granted = new Set(permissions);
  const can = (p: string) => isOwner || granted.has(p);
  const all = navigationModules(can, MODULES);
  const raw = useSyncExternalStore(subscribe, readSaved, () => null);
  const countRaw = useSyncExternalStore(subscribe, readCount, () => null);
  const width = useSyncExternalStore(subscribeWidth, readWidth, () => 0);
  const countSetting = parseSlotSetting(countRaw);
  const slots = resolveSlots(countSetting, width, all.length);
  const pinnedIds = pickPinned(all.map((m) => m.id), parseSaved(raw), slots);
  const pinned = pinnedIds.map((id) => all.find((m) => m.id === id)!).filter(Boolean);
  const rest = all.filter((m) => !pinnedIds.includes(m.id));
  const [open, setOpen] = useState(false);
  const [sheetClosing, setSheetClosing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string[]>([]);
  const [draftCount, setDraftCount] = useState<SlotSetting>("auto");
  const [quick, setQuick] = useState<Quick | null>(null);
  const [quickClosing, setQuickClosing] = useState(false);
  const [drag, setDrag] = useState(0);
  const sheetRef = useRef<HTMLDivElement>(null);
  const quickRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const press = useRef<{ timer: number | null; x: number; y: number; dragging: boolean; suppress: boolean }>({ timer: null, x: 0, y: 0, dragging: false, suppress: false });

  // Blatt und Schnellmenü schließen beim Seitenwechsel
  const [lastPath, setLastPath] = useState(pathname);
  // Ziel des letzten Antippens: Die Kapsel gleitet sofort dorthin, nicht erst nach dem Laden.
  const [tapped, setTapped] = useState<string | null>(null);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setOpen(false);
    setSheetClosing(false);
    setEditing(false);
    setTapped(null);
    setQuick(null);
    setQuickClosing(false);
  }

  // „Zuletzt geöffnet“ merken (nur auf diesem Gerät): Detailseite + ihre Überschrift
  useEffect(() => {
    const area = MODULES.find((m) => isRecentWorthy(pathname, m.href));
    if (!area) return;
    const t = window.setTimeout(() => {
      // Next.js hält vorherige Seiten unsichtbar vor – nur die sichtbare Überschrift zählt.
      const h1 = Array.from(document.querySelectorAll<HTMLElement>("#inhalt h1")).find((h) => h.offsetParent !== null);
      const title = h1?.textContent ?? "";
      try { localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(addRecent(readRecents(), { href: pathname, title }, area.href))); } catch { /* privat-Modus */ }
    }, 900);
    return () => window.clearTimeout(t);
  }, [pathname]);

  const overlay = open ? "sheet" : quick ? "quick" : null;
  useEffect(() => {
    if (!overlay) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { if (overlay === "sheet") closeSheet(); else closeQuick(); } };
    document.addEventListener("keydown", onKey);
    (overlay === "sheet" ? sheetRef : quickRef).current?.querySelector<HTMLElement>("a, button")?.focus();
    return () => document.removeEventListener("keydown", onKey);
  });

  function closeSheet() {
    if (!open || sheetClosing) return;
    setSheetClosing(true);
    window.setTimeout(() => { setOpen(false); setSheetClosing(false); setEditing(false); }, CLOSE_MS);
  }
  function closeQuick() {
    if (!quick || quickClosing) return;
    setQuickClosing(true);
    window.setTimeout(() => { setQuick(null); setQuickClosing(false); }, CLOSE_MS);
  }
  function openQuick(m: (typeof pinned)[number], el: HTMLElement) {
    const r = el.getBoundingClientRect();
    const recents = recentsFor(readRecents(), m.href);
    const actions = quickActionsFor(m.id, can);
    setOpen(false);
    setQuickClosing(false);
    setQuick({ id: m.id, label: m.label, href: m.href, x: r.left + r.width / 2, recents, actions });
    try { navigator.vibrate?.(8); } catch { /* nicht überall erlaubt */ }
  }

  const here = tapped ?? pathname;
  const activePinned = pinned.findIndex((m) => isActive(m.href, here));
  const activeIndex = open && !sheetClosing ? slots : activePinned >= 0 ? activePinned : rest.some((m) => isActive(m.href, here)) ? slots : -1;
  const restBadge = rest.reduce((n, m) => n + (badges[m.id] ?? 0), 0);

  // --- Gesten auf der Leiste: gedrückt halten = Schnellmenü, waagerecht wischen = Bereich wechseln
  function slotWidth() { return (innerRef.current?.clientWidth ?? 0) / (slots + 1); }
  function clearTimer() { if (press.current.timer) { window.clearTimeout(press.current.timer); press.current.timer = null; } }
  function onBarDown(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    press.current = { timer: null, x: e.clientX, y: e.clientY, dragging: false, suppress: false };
    const item = (e.target as HTMLElement).closest<HTMLElement>("[data-tab]");
    const m = item ? pinned.find((p) => p.id === item.dataset.tab) : undefined;
    if (m && item) {
      press.current.timer = window.setTimeout(() => { press.current.timer = null; press.current.suppress = true; openQuick(m, item); }, LONG_PRESS_MS);
    }
  }
  function onBarMove(e: PointerEvent<HTMLDivElement>) {
    const dx = e.clientX - press.current.x, dy = e.clientY - press.current.y;
    if (!press.current.dragging && Math.abs(dx) > 10) clearTimer();
    if (!press.current.dragging && Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) && activePinned >= 0 && !open && !quick && e.buttons !== 0) {
      press.current.dragging = true;
      try { innerRef.current?.setPointerCapture(e.pointerId); } catch { /* ältere Browser */ }
    }
    if (press.current.dragging) {
      const w = slotWidth();
      setDrag(Math.max(-activePinned * w, Math.min((slots - 1 - activePinned) * w, dx)));
    }
  }
  function onBarUp() {
    clearTimer();
    if (!press.current.dragging) return;
    press.current.dragging = false;
    press.current.suppress = true;
    const w = slotWidth();
    const target = w ? Math.round(activePinned + drag / w) : activePinned;
    setDrag(0);
    if (target !== activePinned && pinned[target]) {
      setTapped(pinned[target].href);
      router.push(pinned[target].href, { transitionTypes: tabDirection(activePinned, target) });
    }
    window.setTimeout(() => { press.current.suppress = false; }, 50);
  }
  function guardClick(e: MouseEvent, href: string) {
    if (press.current.suppress) { e.preventDefault(); press.current.suppress = false; return; }
    if (!isActive(href, pathname)) setTapped(href);
  }

  const draftSlots = resolveSlots(draftCount, width, all.length);
  function toggleDraft(id: string) {
    setDraft((d) => (d.includes(id) ? d.filter((x) => x !== id) : d.length >= draftSlots ? d : [...d, id]));
  }
  function changeDraftCount(value: string) {
    const next = value === "auto" ? "auto" : Number(value);
    setDraftCount(next);
    const n = resolveSlots(next, width, all.length);
    setDraft((d) => d.slice(0, n));
  }

  const pillX = `calc(${Math.max(activeIndex, 0) * 100}% + ${drag}px)`;
  const quickLeft = quick ? `clamp(12px, calc(${quick.x}px - 130px), calc(100vw - 272px))` : undefined;

  return (
    <>
      <nav className={`tabbar${quick && !quickClosing ? " is-dimmed" : ""}`} aria-label="Hauptnavigation">
        <div className="tabbar__inner" ref={innerRef} style={{ ["--slots" as string]: slots + 1 }}
          onPointerDown={onBarDown} onPointerMove={onBarMove} onPointerUp={onBarUp} onPointerCancel={onBarUp}>
          <span className={`tabbar__pill${activeIndex < 0 ? " is-hidden" : ""}${drag ? " is-dragging" : ""}`} aria-hidden="true" style={{ transform: `translateX(${pillX})` }} />
          {pinned.map((m, i) => {
            const active = isActive(m.href, here) && !open && !drag;
            const n = badges[m.id] ?? 0;
            return (
              <Link key={m.id} href={m.href} className={`tabbar__item${quick?.id === m.id && !quickClosing ? " is-held" : ""}`}
                aria-current={active ? "page" : undefined} title={m.label} data-tab={m.id} draggable={false}
                aria-haspopup="menu" transitionTypes={tabDirection(activePinned, i)}
                onClick={(e) => guardClick(e, m.href)}
                onContextMenu={(e) => { e.preventDefault(); clearTimer(); openQuick(m, e.currentTarget); }}>
                <span className="tabbar__icon"><Icon name={m.icon} size={24} strokeWidth={active ? 2.3 : 1.8} /></span>
                <span className="sr-only">{m.label}</span>
                {n > 0 && <span className="tabbar__badge" aria-label={`${n} ungelesen`}>{n > 99 ? "99+" : n}</span>}
              </Link>
            );
          })}
          <button type="button" className="tabbar__item" aria-expanded={open} aria-controls="mehr-blatt" title="Mehr"
            data-active={activeIndex === slots || undefined}
            onClick={() => { setQuick(null); if (open) closeSheet(); else { setOpen(true); setEditing(false); } }}>
            <span className={`tabbar__icon tabbar__morph${open && !sheetClosing ? " is-open" : ""}`}><Icon name={open && !sheetClosing ? "x" : "more"} size={24} strokeWidth={1.9} /></span>
            <span className="sr-only">{open ? "Schließen" : "Mehr"}</span>
            {restBadge > 0 && !open && <span className="tabbar__badge" aria-hidden="true">{restBadge > 99 ? "99+" : restBadge}</span>}
          </button>
        </div>
      </nav>

      {quick && (
        <>
          <div className={`sheet-backdrop${quickClosing ? " is-closing" : ""}`} onClick={closeQuick} onContextMenu={(e) => { e.preventDefault(); closeQuick(); }} aria-hidden="true" />
          <div className={`quick${quickClosing ? " is-closing" : ""}`} id="schnellmenue" role="menu" aria-label={`Schnellmenü ${quick.label}`} ref={quickRef}
            style={{ left: quickLeft, ["--origin-x" as string]: `calc(${quick.x}px - ${quickLeft})` }}>
            {quick.recents.length > 0 && <p className="quick__head">Zuletzt geöffnet</p>}
            {quick.recents.map((r, i) => (
              <Link key={r.href} href={r.href} role="menuitem" className="quick__item" style={{ ["--i" as string]: i }}>
                <Icon name="clock" size={18} /><span>{r.title}</span>
              </Link>
            ))}
            {quick.recents.length > 0 && <hr className="quick__sep" />}
            <Link href={quick.href} role="menuitem" className="quick__item" style={{ ["--i" as string]: quick.recents.length }}>
              <Icon name={pinned.find((p) => p.id === quick.id)?.icon ?? "dashboard"} size={18} /><span>{quick.label} öffnen</span>
            </Link>
            {quick.actions.map((a, i) => (
              <Link key={a.href} href={a.href} role="menuitem" className="quick__item quick__item--action" style={{ ["--i" as string]: quick.recents.length + 1 + i }}>
                <Icon name={a.create ? "plus" : "arrow"} size={18} /><span>{a.label}</span>
              </Link>
            ))}
          </div>
        </>
      )}

      {open && (
        <>
          <div className={`sheet-backdrop${sheetClosing ? " is-closing" : ""}`} onClick={closeSheet} aria-hidden="true" />
          <div className={`sheet${sheetClosing ? " is-closing" : ""}`} id="mehr-blatt" role="dialog" aria-modal="true" aria-label="Alle Bereiche" ref={sheetRef}>
            <div className="sheet__grip" aria-hidden="true" />
            {!editing ? (
              <>
                <ul className="sheet__grid">
                  {rest.map((m) => (
                    <li key={m.id}>
                      <Link href={m.href} className="sheet__item" aria-current={isActive(m.href, pathname) ? "page" : undefined}>
                        <span className="sheet__icon"><Icon name={m.icon} size={24} /></span>
                        <span>{m.label}</span>
                        {(badges[m.id] ?? 0) > 0 && <span className="tabbar__badge">{badges[m.id]}</span>}
                      </Link>
                    </li>
                  ))}
                </ul>
                <button type="button" className="btn sheet__edit" onClick={() => { setDraft(pinnedIds); setDraftCount(countSetting); setEditing(true); }}>Leiste anpassen</button>
              </>
            ) : (
              <>
                <label className="sheet__count">
                  <span>Symbole in der Leiste</span>
                  <select value={String(draftCount)} onChange={(e) => changeDraftCount(e.currentTarget.value)}>
                    <option value="auto">Automatisch – passend zu diesem Gerät ({autoSlots(width)})</option>
                    {Array.from({ length: MAX_SLOTS - MIN_SLOTS + 1 }, (_, i) => MIN_SLOTS + i).map((n) => (
                      <option key={n} value={n}>{n}</option>
                    ))}
                  </select>
                </label>
                <p className="sheet__hint">Wähle bis zu {draftSlots} Bereiche für die Leiste ({draft.length}/{draftSlots}). Freie Plätze werden automatisch aufgefüllt.</p>
                <ul className="sheet__grid">
                  {all.map((m) => {
                    const on = draft.includes(m.id);
                    return (
                      <li key={m.id}>
                        <button type="button" className={`sheet__item${on ? " is-on" : ""}`} aria-pressed={on} onClick={() => toggleDraft(m.id)}
                          disabled={!on && draft.length >= draftSlots}>
                          <span className="sheet__icon"><Icon name={on ? "check" : m.icon} size={24} /></span>
                          <span>{m.label}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <div className="sheet__actions">
                  <button type="button" className="btn" onClick={() => setEditing(false)}>Abbrechen</button>
                  <button type="button" className="btn" onClick={() => { writeSaved([]); writeCount("auto"); setEditing(false); }}>Standard</button>
                  <button type="button" className="btn btn--primary" disabled={draft.length === 0} onClick={() => { writeSaved(draft); writeCount(draftCount); setEditing(false); }}>Speichern</button>
                </div>
              </>
            )}
          </div>
        </>
      )}
    </>
  );
}
