"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { MODULES, isActive, navigationModules } from "@/lib/modules";
import { Icon } from "./Icon";

/** Auf schmalen Handys passen so viele Punkte nebeneinander; der Rest kommt unter „Mehr“. */
const PHONE_VISIBLE = 4;

/**
 * Untere Hauptnavigation – auf allen Geräten (Handy, iPad, Laptop, PC).
 * Zeigt nur fertige Module, für die der Benutzer das nötige Recht hat.
 * Auf Handys (bis 600 px) werden bei mehr als fünf Punkten die übrigen in „Mehr“ gesammelt.
 */
export function BottomNav({ permissions, isOwner, badges = {} }: { permissions: string[]; isOwner: boolean; badges?: Record<string, number> }) {
  const pathname = usePathname();
  const granted = new Set(permissions);
  const items = navigationModules((p) => isOwner || granted.has(p), MODULES);
  const overflow = items.length > PHONE_VISIBLE + 1;
  const extra = overflow ? items.slice(PHONE_VISIBLE) : [];
  const extraActive = extra.some((m) => isActive(m.href, pathname));
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Schließt das Mehr-Menü bei Seitenwechsel, Escape oder Tippen daneben.
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setOpen(false);
  }
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  return (
    <nav className={`bottom-nav${overflow ? " bottom-nav--overflow" : ""}${open ? " bottom-nav--open" : ""}`} aria-label="Hauptnavigation">
      <ul className="bottom-nav__list">
        {items.map((m, i) => {
          const active = isActive(m.href, pathname);
          return (
            <li key={m.id} className={overflow && i >= PHONE_VISIBLE ? "bottom-nav__extra" : undefined}>
              <Link href={m.href} className="bottom-nav__link" aria-current={active ? "page" : undefined}>
                <Icon name={m.icon} size={22} />
                <span>{m.label}</span>
                {(badges[m.id] ?? 0) > 0 && (
                  <span className="bottom-nav__badge" aria-label={`${badges[m.id]} ungelesen`}>{badges[m.id] > 99 ? "99+" : badges[m.id]}</span>
                )}
              </Link>
            </li>
          );
        })}
        {overflow && (
          <li className="bottom-nav__more">
            <div ref={ref} style={{ position: "relative" }}>
              <button
                type="button"
                className="bottom-nav__link"
                aria-expanded={open}
                aria-controls="nav-more"
                data-active={extraActive || undefined}
                onClick={() => setOpen((o) => !o)}
              >
                <Icon name="more" size={22} />
                <span>Mehr</span>
              </button>
              {open && (
                <ul id="nav-more" className="bottom-nav__sheet" aria-label="Weitere Bereiche">
                  {extra.map((m) => (
                    <li key={m.id}>
                      <Link href={m.href} className="bottom-nav__sheet-link" aria-current={isActive(m.href, pathname) ? "page" : undefined}>
                        <Icon name={m.icon} size={20} />
                        <span>{m.label}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </li>
        )}
      </ul>
    </nav>
  );
}
