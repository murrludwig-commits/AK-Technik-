"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { isActive, navigationModules } from "@/lib/modules";
import { Icon } from "./Icon";

/**
 * Untere Hauptnavigation – auf allen Geräten (Handy, iPad, Laptop, PC).
 * Zeigt nur Module, die bereits verfügbar sind.
 */
export function BottomNav() {
  const pathname = usePathname();
  const items = navigationModules();

  return (
    <nav className="bottom-nav" aria-label="Hauptnavigation">
      <ul className="bottom-nav__list">
        {items.map((m) => {
          const active = isActive(m.href, pathname);
          return (
            <li key={m.id}>
              <Link
                href={m.href}
                className="bottom-nav__link"
                aria-current={active ? "page" : undefined}
              >
                <Icon name={m.icon} size={22} />
                <span>{m.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
