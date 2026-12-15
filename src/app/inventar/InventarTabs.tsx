import Link from "next/link";
import { can, type CurrentUser } from "@/lib/auth";

export function InventarTabs({ user, current }: { user: CurrentUser; current: "liste" | "scan" | "stammdaten" }) {
  const tabs = [
    { id: "liste", href: "/inventar", label: "Geräte", show: true },
    { id: "scan", href: "/inventar/scan", label: "Scannen", show: true },
    { id: "stammdaten", href: "/inventar/stammdaten", label: "Kategorien & Lagerorte", show: can(user, "inventory.edit") },
  ].filter((t) => t.show);
  return (
    <nav aria-label="Inventar" className="tabs no-print">
      {tabs.map((t) => (
        <Link key={t.id} href={t.href} aria-current={t.id === current ? "page" : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
