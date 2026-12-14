"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MODULES, isActive, navigationModules } from "@/lib/modules";
import { Icon } from "./Icon";

/**
 * Untere Hauptnavigation – auf allen Geräten (Handy, iPad, Laptop, PC).
 * Zeigt nur fertige Module, für die der Benutzer das nötige Recht hat.
 */
export function BottomNav({ permissions, isOwner }: { permissions: string[]; isOwner: boolean }) {
  const pathname = usePathname();
  const granted = new Set(permissions);
  const items = navigationModules((p) => isOwner || granted.has(p), MODULES);

  return (
    <nav className="bottom-nav" aria-label="Hauptnavigation">
      <ul className="bottom-nav__list">
        {items.map((m) => {
          const active = isActive(m.href, pathname);
          return (
            <li key={m.id}>
              <Link href={m.href} className="bottom-nav__link" aria-current={active ? "page" : undefined}>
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
