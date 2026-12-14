import Link from "next/link";
import { Suspense } from "react";
import { DatabaseStatus, DatabaseStatusFallback } from "@/components/DatabaseStatus";
import { Icon } from "@/components/Icon";
import { plannedModules } from "@/lib/modules";

export default function DashboardPage() {
  const planned = plannedModules();

  return (
    <>
      <header className="page-header">
        <div className="brand">
          <div className="brand__mark">
            <Icon name="bolt" size={22} strokeWidth={2.2} />
          </div>
          <div>
            <p className="eyebrow" style={{ margin: 0 }}>
              AK Technik Center
            </p>
            <h1 className="page-title">Dashboard</h1>
          </div>
        </div>
      </header>

      <div className="grid">
        <section className="card" aria-labelledby="h-status">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
            <h2 id="h-status" className="card__title">
              Systemstatus
            </h2>
            <Link href="/system" style={{ fontSize: 14 }}>
              Details
            </Link>
          </div>
          <Suspense fallback={<DatabaseStatusFallback />}>
            <DatabaseStatus />
          </Suspense>
        </section>

        <section className="card card--accent" aria-labelledby="h-aufbau">
          <h2 id="h-aufbau" className="card__title">
            Im Aufbau
          </h2>
          <p className="text-soft" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
            Das AK Technik Center wird Modul für Modul gebaut. Ein Bereich erscheint erst in der Navigation, wenn er
            vollständig funktioniert.
          </p>
          <ul className="list" aria-label="Geplante Module">
            {planned.map((m) => (
              <li key={m.id} className="list__row">
                <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span className="muted">
                    <Icon name={m.icon} size={18} />
                  </span>
                  <span style={{ display: "flex", flexDirection: "column" }}>
                    <span style={{ fontSize: 14, fontWeight: 600 }}>{m.label}</span>
                    <span className="muted" style={{ fontSize: 12 }}>
                      {m.description}
                    </span>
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
