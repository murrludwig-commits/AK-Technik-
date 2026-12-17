"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { releaseAiLock } from "@/app/ki/actions";
import type { AiStatus } from "@/lib/ai/types";
import { AkInfoChat } from "./AkInfoChat";

const HOLD_MS = 450;
const STORE = "akinfo-position";

/**
 * Schwebende Sprechblase am rechten Rand.
 * Antippen öffnet den Chat; Finger/Maustaste gedrückt halten → verschieben (entlang des Rands).
 */
export function AkInfoBubble({ status, isManager, motion = "dezent" }: { status: AiStatus; isManager: boolean; motion?: "dezent" | "verspielt" }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [bottom, setBottom] = useState(112);
  const [dragging, setDragging] = useState(false);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const moved = useRef(false);
  const startY = useRef(0);
  const startBottom = useRef(112);

  // Animationsstil für AK Info (auch für die Vollbild-Seite): Schüler verspielt, sonst dezent.
  useEffect(() => {
    document.documentElement.dataset.aiMotion = motion;
  }, [motion]);
  useEffect(() => () => { if (closeTimer.current) clearTimeout(closeTimer.current); }, []);

  useEffect(() => {
    const saved = Number(localStorage.getItem(STORE));
    // Gespeicherte Position erst im Browser lesbar.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (Number.isFinite(saved) && saved > 0) setBottom(saved);
  }, []);


  function clamp(v: number) {
    return Math.min(Math.max(v, 90), window.innerHeight - 80);
  }

  function onPointerDown(e: React.PointerEvent<HTMLButtonElement>) {
    moved.current = false;
    startY.current = e.clientY;
    startBottom.current = bottom;
    e.currentTarget.setPointerCapture(e.pointerId);
    holdTimer.current = setTimeout(() => {
      setDragging(true);
      if (navigator.vibrate) navigator.vibrate(30);
    }, HOLD_MS);
  }

  function onPointerMove(e: React.PointerEvent<HTMLButtonElement>) {
    if (!dragging) {
      if (Math.abs(e.clientY - startY.current) > 8 && holdTimer.current) {
        clearTimeout(holdTimer.current);
        holdTimer.current = null;
      }
      return;
    }
    moved.current = true;
    setBottom(clamp(startBottom.current - (e.clientY - startY.current)));
  }

  function onPointerUp() {
    if (holdTimer.current) clearTimeout(holdTimer.current);
    holdTimer.current = null;
    if (dragging) {
      setDragging(false);
      localStorage.setItem(STORE, String(bottom));
      return;
    }
    if (!moved.current) toggle();
  }

  /** Schließen mit kurzer Ausblend-Animation (ohne Animation sofort). */
  const close = useCallback(() => {
    void releaseAiLock();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) { setOpen(false); return; }
    setClosing(true);
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => { setOpen(false); setClosing(false); }, motion === "verspielt" ? 220 : 160);
  }, [motion]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  function toggle() {
    if (open) close();
    else setOpen(true);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLButtonElement>) {
    // Tastatur: Pfeile verschieben, Enter/Leertaste öffnen (Barrierefreiheit)
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const v = clamp(bottom + (e.key === "ArrowUp" ? 24 : -24));
      setBottom(v);
      localStorage.setItem(STORE, String(v));
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      toggle();
    }
  }

  // Auf der Vollbild-Seite ist der Chat schon offen – keine zweite Blase.
  // Nicht auf der KI-Seite selbst und nicht im Chatraum (dort liegt unten rechts der Senden-Knopf).
  if (pathname === "/ki" || pathname.startsWith("/ki/") || /^\/chat\/[0-9a-f-]{36}$/.test(pathname)) return null;

  return (
    <>
      {!open && (
      <button
        type="button"
        className={`ak-bubble${dragging ? " is-dragging" : ""}${open ? " is-open" : ""}`}
        style={{ bottom }}
        aria-label={open ? `${status.name} schließen` : `${status.name} öffnen (gedrückt halten zum Verschieben)`}
        aria-expanded={open}
        aria-controls="ak-info-panel"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => { if (holdTimer.current) clearTimeout(holdTimer.current); setDragging(false); }}
        onKeyDown={onKeyDown}
        onContextMenu={(e) => e.preventDefault()}
      >
        <span className="ak-bubble__halo" aria-hidden="true" />
        <svg viewBox="0 0 56 52" width="56" height="52" aria-hidden="true">
          <defs>
            <linearGradient id="akb" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#67e8f9" />
              <stop offset="0.55" stopColor="#22d3ee" />
              <stop offset="1" stopColor="#6366f1" />
            </linearGradient>
          </defs>
          <path d="M14 2h28a12 12 0 0 1 12 12v14a12 12 0 0 1-12 12H26l-10 9v-9h-2A12 12 0 0 1 2 28V14A12 12 0 0 1 14 2z" fill="url(#akb)" />
          <path className="ak-bubble__star" d="M28 11l2.2 5.8L36 19l-5.8 2.2L28 27l-2.2-5.8L20 19l5.8-2.2z" fill="#04212f" />
          <circle cx="38" cy="27" r="2.2" fill="#04212f" />
        </svg>
      </button>
      )}

      {open && (
        <div className={`ak-panel${closing ? " is-closing" : ""}`} id="ak-info-panel" role="dialog" aria-modal="false" aria-label={status.name}>
          <div className="ak-panel__head">
            <span className="ak-panel__orb" aria-hidden="true" />
            <strong style={{ fontFamily: "var(--font-display)", fontSize: 18 }}>{status.name}</strong>
            <a href="/ki" className="ai-tool" style={{ marginLeft: "auto" }}>Vollbild</a>
            <button type="button" className="ai-tool" onClick={toggle} aria-label="Schließen">✕</button>
          </div>
          <AkInfoChat initialStatus={status} name={status.name} compact isManager={isManager} />
        </div>
      )}
    </>
  );
}
