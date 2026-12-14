import type { Metadata } from "next";
import { Suspense } from "react";
import { DatabaseStatus, DatabaseStatusFallback } from "@/components/DatabaseStatus";
import { MODULES } from "@/lib/modules";
import pkg from "../../../package.json";

export const metadata: Metadata = { title: "System" };

export default function SystemPage() {
  const available = MODULES.filter((m) => m.available).length;

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>
            Owner-Systemsteuerung
          </p>
          <h1 className="page-title">Systemstatus</h1>
        </div>
      </header>

      <div className="grid">
        <section className="card" aria-labelledby="h-db">
          <h2 id="h-db" className="card__title">
            Datenbank
          </h2>
          <Suspense fallback={<DatabaseStatusFallback />}>
            <DatabaseStatus detailed />
          </Suspense>
        </section>

        <section className="card" aria-labelledby="h-app">
          <h2 id="h-app" className="card__title">
            Anwendung
          </h2>
          <dl className="dl">
            <div>
              <dt>App-Version</dt>
              <dd>{pkg.version}</dd>
            </div>
            <div>
              <dt>Verfügbare Module</dt>
              <dd>
                {available} von {MODULES.length}
              </dd>
            </div>
            <div>
              <dt>Datenhaltung</dt>
              <dd>Supabase · EU (Frankfurt)</dd>
            </div>
          </dl>
          <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
            Benutzer, Sitzungen, Backups und Sicherheitsprotokolle erscheinen hier, sobald die Anmeldung (Phase 1)
            fertig ist. Ab dann ist diese Seite nur für Owner und berechtigte Administratoren sichtbar.
          </p>
        </section>
      </div>
    </>
  );
}
