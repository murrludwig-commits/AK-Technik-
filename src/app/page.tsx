import Link from "next/link";
import { Suspense } from "react";
import { DatabaseStatus, DatabaseStatusFallback } from "@/components/DatabaseStatus";
import { Icon } from "@/components/Icon";
import { PageSkeleton } from "@/components/PageSkeleton";
import { can, requireUser } from "@/lib/auth";
import { plannedModules } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

export default function DashboardPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Dashboard />
    </Suspense>
  );
}

function greeting(now = new Date()): string {
  const h = Number(new Intl.DateTimeFormat("de-DE", { hour: "numeric", hourCycle: "h23", timeZone: "Europe/Berlin" }).format(now));
  return h < 11 ? "Guten Morgen" : h < 18 ? "Guten Tag" : "Guten Abend";
}

async function Dashboard() {
  const user = await requireUser();
  const planned = plannedModules();
  const today = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Berlin" }).format(new Date());

  return (
    <>
      <header className="page-header">
        <div className="brand">
          <div className="brand__mark">
            <Icon name="bolt" size={22} strokeWidth={2.2} />
          </div>
          <div>
            <p className="eyebrow" style={{ margin: 0 }}>AK Technik Center · {today}</p>
            <h1 className="page-title">
              {greeting()}, {user.profile.first_name || "willkommen"}
            </h1>
          </div>
        </div>
        <Link href="/profil" className="header-meta">
          <span style={{ fontSize: 14, fontWeight: 600, color: "var(--text)" }}>{user.role?.name ?? "–"}</span>
          <span className="muted" style={{ fontSize: 12 }}>{user.profile.member_number}</span>
        </Link>
      </header>

      <div className="grid">
        {can(user, "users.manage") && (
          <Suspense fallback={null}>
            <PendingCard />
          </Suspense>
        )}

        {can(user, "system.view") && (
          <section className="card" aria-labelledby="h-status">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
              <h2 id="h-status" className="card__title">Systemstatus</h2>
              <Link href="/system" style={{ fontSize: 14 }}>Details</Link>
            </div>
            <Suspense fallback={<DatabaseStatusFallback />}>
              <DatabaseStatus />
            </Suspense>
          </section>
        )}

        <section className="card card--accent" aria-labelledby="h-aufbau">
          <h2 id="h-aufbau" className="card__title">Im Aufbau</h2>
          <p className="text-soft" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
            Das AK Technik Center wird Modul für Modul gebaut. Ein Bereich erscheint erst in der Navigation, wenn er vollständig funktioniert.
          </p>
          <ul className="list" aria-label="Geplante Module">
            {planned.map((m) => (
              <li key={m.id} className="list__row">
                <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span className="muted"><Icon name={m.icon} size={18} /></span>
                  <span style={{ display: "flex", flexDirection: "column" }}>
                    <span style={{ fontSize: 14, fontWeight: 600 }}>{m.label}</span>
                    <span className="muted" style={{ fontSize: 12 }}>{m.description}</span>
                  </span>
                </span>
                <span className="chip chip--info">Phase {m.phase}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}

/** Echte Anzahl der Konten, die auf Freigabe warten. */
async function PendingCard() {
  const supabase = await createClient();
  const { count } = await supabase.from("profiles").select("id", { count: "exact", head: true }).eq("status", "pending");
  if (!count) return null;
  return (
    <section className="card" aria-labelledby="h-pending" style={{ borderColor: "var(--warn-fg)" }}>
      <h2 id="h-pending" className="card__title">Freigaben</h2>
      <p className="text-soft" style={{ margin: 0 }}>
        {count === 1 ? "1 neues Konto wartet" : `${count} neue Konten warten`} auf deine Freigabe.
      </p>
      <Link href="/benutzer?status=pending" className="btn btn--primary" style={{ alignSelf: "flex-start" }}>
        Jetzt prüfen
      </Link>
    </section>
  );
}
