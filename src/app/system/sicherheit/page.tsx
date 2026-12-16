import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { can, requireUser } from "@/lib/auth";
import { deviceLabel } from "@/lib/devices";
import { createClient } from "@/lib/supabase/server";
import { signOutUser } from "../steuerung/actions";

export const metadata: Metadata = { title: "Sicherheit" };

interface Security {
  sitzungen: { user_id: string; name: string; owner: boolean; seit: string; aktiv: string; geraet: string | null; ip: string | null }[];
  anmeldungen: { zeit: string; name: string | null; ip: string | null; geraet: string | null }[];
  warnungen: { art: string; name: string; text: string }[];
  rechteaenderungen: { zeit: string; aktion: string; von: string | null; betrifft: string | null }[];
  darf_abmelden: boolean;
}

const ACTION: Record<string, string> = {
  "user.role_change": "Rolle geändert",
  "user.permission_override": "Individuelles Recht geändert",
  "role.permission_change": "Rollenrecht geändert",
  "role.create": "Rolle angelegt",
  "role.delete": "Rolle gelöscht",
  "system.maintenance": "Wartungsmodus geschaltet",
  "system.emergency": "Notfallmodus geschaltet",
  "system.feature": "Funktion geschaltet",
  "security.signout": "Person abgemeldet",
};

const dtFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" });

export default function SecurityPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SecurityView />
    </Suspense>
  );
}

async function SecurityView() {
  const user = await requireUser();
  if (!can(user, "audit.view") && !can(user, "users.manage")) return <NoAccess permission="audit.view" />;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("security_overview");
  const s = data as Security | null;
  if (error || !s) return <p role="alert" className="notice notice--error">Die Sicherheitsübersicht konnte nicht geladen werden.</p>;

  // Sitzungen nach Person zusammenfassen
  const people = new Map<string, { name: string; owner: boolean; rows: Security["sitzungen"] }>();
  for (const r of s.sitzungen) {
    const e = people.get(r.user_id) ?? { name: r.name, owner: r.owner, rows: [] };
    e.rows.push(r);
    people.set(r.user_id, e);
  }

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/system">System</Link></p>
          <h1 className="page-title">Sicherheit</h1>
        </div>
      </header>

      <section className="card" aria-labelledby="h-warn">
        <h2 id="h-warn" className="card__title">Warnungen</h2>
        {s.warnungen.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>Keine Auffälligkeiten.</p>
        ) : (
          <ul className="list">
            {s.warnungen.map((w, i) => <li key={i} className="list__row"><span><span className="chip chip--warn">Achtung</span> <strong>{w.name}</strong>: {w.text}</span></li>)}
          </ul>
        )}
      </section>

      <section className="card" aria-labelledby="h-sitz">
        <h2 id="h-sitz" className="card__title">Angemeldete Geräte ({s.sitzungen.length})</h2>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>Bei einem verlorenen Gerät: Person abmelden. Alle Geräte der Person müssen sich dann neu anmelden.</p>
        {[...people.entries()].map(([id, p]) => (
          <div key={id} className="card" style={{ background: "var(--surface-sunken)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
              <strong>{p.name || "–"}{p.owner ? " (Owner)" : ""}</strong>
              {s.darf_abmelden && (!p.owner || user.isOwner) && (
                <ActionForm action={signOutUser} submitLabel="Überall abmelden" variant="secondary" className="form form--inline">
                  <input type="hidden" name="user" value={id} />
                </ActionForm>
              )}
            </div>
            <ul className="list">
              {p.rows.map((r, i) => (
                <li key={i} className="list__row">
                  <span>{deviceLabel(r.geraet)}</span>
                  <span className="muted" style={{ fontSize: 13 }}>aktiv {dtFmt.format(new Date(r.aktiv))}{r.ip ? ` · ${r.ip}` : ""}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      <section className="card" aria-labelledby="h-login">
        <h2 id="h-login" className="card__title">Letzte Anmeldungen</h2>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th scope="col">Zeit</th><th scope="col">Person</th><th scope="col">Gerät</th><th scope="col">IP-Adresse</th></tr></thead>
            <tbody>
              {s.anmeldungen.length === 0 && <tr><td colSpan={4} className="muted">Noch keine Anmeldungen seit Einführung des Protokolls.</td></tr>}
              {s.anmeldungen.map((a, i) => (
                <tr key={i}><td className="muted">{dtFmt.format(new Date(a.zeit))}</td><td>{a.name || "–"}</td><td>{deviceLabel(a.geraet)}</td><td className="muted">{a.ip ?? "–"}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card" aria-labelledby="h-rechte">
        <h2 id="h-rechte" className="card__title">Rechte- und Systemänderungen (30 Tage)</h2>
        {s.rechteaenderungen.length === 0 ? <p className="muted" style={{ margin: 0 }}>Keine.</p> : (
          <ul className="list">
            {s.rechteaenderungen.map((r, i) => (
              <li key={i} className="list__row"><span>{ACTION[r.aktion] ?? r.aktion}{r.von ? ` · ${r.von}` : ""}</span><span className="muted" style={{ fontSize: 13 }}>{dtFmt.format(new Date(r.zeit))}</span></li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
