import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DatabaseStatus, DatabaseStatusFallback } from "@/components/DatabaseStatus";
import { SystemStatus } from "@/components/SystemStatus";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { can, requireUser } from "@/lib/auth";
import { MODULES } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import { fullName } from "@/lib/types";
import pkg from "../../../package.json";

export const metadata: Metadata = { title: "System" };

const dtFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "medium", timeZone: "Europe/Berlin" });

/** Verständliche Bezeichnungen für Protokollaktionen. */
const ACTION_LABEL: Record<string, string> = {
  "owner.created": "Owner eingerichtet",
  "user.registered_with_invitation": "Registrierung mit Einladung",
  "user.registered_pending": "Registrierung (wartet auf Freigabe)",
  "user.update": "Stammdaten geändert",
  "user.role_change": "Rolle geändert",
  "user.status_change": "Status geändert",
  "user.membership_extended": "Mitgliedschaft verlängert",
  "user.membership_expired": "Mitgliedschaft automatisch beendet",
  "user.permission_override": "Individuelles Recht geändert",
  "role.permission_change": "Rollenrecht geändert",
  "role.create": "Rolle angelegt",
  "role.delete": "Rolle gelöscht",
  "invitation.create": "Einladung erstellt",
  "invitation.revoke": "Einladung widerrufen",
  "profile.self_update": "Eigenes Profil geändert",
  "privacy.consent": "Einwilligung geändert",
  "privacy.deletion_requested": "Löschung beantragt",
  "privacy.deletion_withdrawn": "Löschantrag zurückgezogen",
  "privacy.deletion_rejected": "Löschantrag abgelehnt",
  "privacy.anonymized": "Konto gelöscht (anonymisiert)",
  "privacy.retention_rule": "Aufbewahrungsfrist geändert",
  "privacy.consent_kind": "Einwilligungsart geändert",
  "system.maintenance": "Wartungsmodus geschaltet",
  "system.emergency": "Notfallmodus geschaltet",
  "system.feature": "Funktion an-/ausgeschaltet",
  "security.signout": "Person überall abgemeldet",
  "security.own_signout": "Eigenes Gerät abgemeldet",
  "backup.created": "Sicherung erstellt",
  "backup.failed": "Sicherung fehlgeschlagen",
  "backup.restored": "Einträge aus Sicherung zurückgeholt",
  "backup.keep": "Backup-Aufbewahrung geändert",
  "custom.field": "Eigenes Feld geändert",
  "custom.status": "Eigener Status geändert",
  "custom.status_name": "Statusname geändert",
  "security.pin_set": "PIN-Sperre eingerichtet",
  "security.pin_removed": "PIN-Sperre ausgeschaltet",
  "security.pin_lockout": "Abgemeldet nach 5 falschen PINs",
  "security.mfa_reset": "Zwei-Faktor-Anmeldung zurückgesetzt",
};

export default function SystemPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SystemContent />
    </Suspense>
  );
}

async function SystemContent() {
  const user = await requireUser();
  if (!can(user, "system.view")) return <NoAccess permission="system.view" />;
  const available = MODULES.filter((m) => m.available).length;

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>Owner-Systemsteuerung</p>
          <h1 className="page-title">System</h1>
        </div>
      </header>

      <nav className="toolbar no-print" aria-label="Systembereiche" style={{ gap: 10 }}>
        <Link href="/system/steuerung" className="btn">Systemsteuerung (Wartung, Funktionen)</Link>
        {(can(user, "audit.view") || can(user, "users.manage")) && <Link href="/system/sicherheit" className="btn">Sicherheit (Geräte, Anmeldungen)</Link>}
        {can(user, "users.manage") && <Link href="/system/datenschutz" className="btn">Datenschutz</Link>}
        {user.isOwner && <Link href="/system/backups" className="btn">Backups</Link>}
        <Link href="/system/anpassung" className="btn">Eigene Felder und Status</Link>
        {can(user, "ai.manage") && <Link href="/ki/einstellungen" className="btn">KI-Einstellungen</Link>}
      </nav>

      <Suspense fallback={<PageSkeleton />}>
        <SystemStatus />
      </Suspense>

      <div className="grid">
        <section className="card" aria-labelledby="h-db">
          <h2 id="h-db" className="card__title">Datenbank</h2>
          <Suspense fallback={<DatabaseStatusFallback />}>
            <DatabaseStatus detailed />
          </Suspense>
        </section>
        <section className="card" aria-labelledby="h-app">
          <h2 id="h-app" className="card__title">Anwendung</h2>
          <dl className="dl">
            <div><dt>App-Version</dt><dd>{pkg.version}</dd></div>
            <div><dt>Verfügbare Module</dt><dd>{available} von {MODULES.length}</dd></div>
            <div><dt>Datenhaltung</dt><dd>Supabase · EU (Frankfurt)</dd></div>
          </dl>
        </section>
      </div>

      {can(user, "audit.view") ? (
        <Suspense fallback={<PageSkeleton />}>
          <AuditLog />
        </Suspense>
      ) : (
        <p className="muted">Für das Änderungsprotokoll fehlt das Recht <code>audit.view</code>.</p>
      )}
    </>
  );
}

async function AuditLog() {
  const supabase = await createClient();
  const { data: entries, error } = await supabase
    .from("audit_log")
    .select("id, occurred_at, actor_id, actor_type, action, entity_type, entity_id")
    .order("occurred_at", { ascending: false })
    .limit(50);

  const ids = [...new Set((entries ?? []).flatMap((e) => [e.actor_id, e.entity_type === "profile" ? e.entity_id : null]).filter(Boolean))] as string[];
  const { data: people } = ids.length
    ? await supabase.from("profiles").select("id, first_name, last_name, email").in("id", ids)
    : { data: [] };
  const nameOf = new Map((people ?? []).map((p) => [p.id, fullName(p)]));

  return (
    <section className="card" aria-labelledby="h-audit">
      <h2 id="h-audit" className="card__title">Änderungsprotokoll</h2>
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>Die letzten 50 Einträge. Einträge können nicht geändert oder gelöscht werden.</p>
      {error && <p className="notice notice--error">Protokoll konnte nicht geladen werden: {error.message}</p>}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col" style={{ width: "20%" }}>Zeit</th>
              <th scope="col" style={{ width: "30%" }}>Aktion</th>
              <th scope="col" style={{ width: "25%" }}>Von</th>
              <th scope="col" style={{ width: "25%" }}>Betrifft</th>
            </tr>
          </thead>
          <tbody>
            {(entries ?? []).length === 0 && <tr><td colSpan={4} className="muted">Noch keine Einträge.</td></tr>}
            {(entries ?? []).map((e) => (
              <tr key={e.id}>
                <td className="muted">{dtFmt.format(new Date(e.occurred_at))}</td>
                <th scope="row">{ACTION_LABEL[e.action] ?? e.action}</th>
                <td>{e.actor_type === "system" ? "System (automatisch)" : e.actor_type === "ai" ? "KI" : (e.actor_id && nameOf.get(e.actor_id)) ?? "–"}</td>
                <td>{e.entity_type === "profile" && e.entity_id ? nameOf.get(e.entity_id) ?? "–" : e.entity_type ?? "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
