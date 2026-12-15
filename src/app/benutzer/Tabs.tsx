import Link from "next/link";
import { can, type CurrentUser } from "@/lib/auth";

export function BenutzerTabs({ user, current }: { user: CurrentUser; current: "liste" | "einladungen" | "rollen" }) {
  const tabs = [
    { id: "liste", href: "/benutzer", label: "Benutzer", show: can(user, "users.view") },
    { id: "einladungen", href: "/benutzer/einladungen", label: "Einladungen", show: can(user, "users.invite") },
    { id: "rollen", href: "/benutzer/rollen", label: "Rollen & Rechte", show: can(user, "roles.manage") },
  ].filter((t) => t.show);
  return (
    <nav aria-label="Benutzerverwaltung" className="tabs">
      {tabs.map((t) => (
        <Link key={t.id} href={t.href} aria-current={t.id === current ? "page" : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
