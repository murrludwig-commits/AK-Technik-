import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { can, requireUser } from "@/lib/auth";
import { REQUEST_STATUS, daysLabel } from "@/lib/privacy";
import { createClient } from "@/lib/supabase/server";
import { decideDeletion, retryPurge, runRetention, saveConsentKind, saveRetention } from "./actions";

export const metadata: Metadata = { title: "Datenschutz – Verwaltung" };

interface Overview {
  antraege: { id: string; name: string; nummer: string; rolle: string | null; grund: string; status: string; erstellt: string; entschieden: string | null; notiz: string | null; von: string | null }[];
  arten: { key: string; label: string; description: string; active: boolean }[];
  einwilligungen: { id: string; name: string; werte: Record<string, boolean> }[];
  fristen: { key: string; label: string; description: string; days: number; enabled: boolean }[];
  letzte_laeufe: { zeit: string; ergebnis: Record<string, number>; von: string | null }[];
  offene_dateien: number;
  is_owner: boolean;
}

const dtFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" });

export default function PrivacyAdminPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PrivacyAdmin />
    </Suspense>
  );
}

async function PrivacyAdmin() {
  const user = await requireUser();
  if (!can(user, "users.manage")) return <NoAccess permission="users.manage" />;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("privacy_admin_overview");
  const o = data as Overview | null;
  if (error || !o) return <p role="alert" className="notice notice--error">Die Übersicht konnte nicht geladen werden.</p>;
  const open = o.antraege.filter((a) => a.status === "offen");
  const done = o.antraege.filter((a) => a.status !== "offen");
  const ruleLabel = new Map(o.fristen.map((f) => [f.key, f.label]));

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/system">System</Link></p>
          <h1 className="page-title">Datenschutz</h1>
        </div>
      </header>

      <section className="card" aria-labelledby="h-antraege">
        <h2 id="h-antraege" className="card__title">Löschanträge {open.length > 0 && <span className="chip chip--warn">{open.length} offen</span>}</h2>
        {open.length === 0 && <p className="muted" style={{ margin: 0 }}>Keine offenen Anträge.</p>}
        {open.map((a) => (
          <div key={a.id} className="card" style={{ background: "var(--surface-sunken)" }}>
            <p style={{ margin: 0 }}><strong>{a.name}</strong> <span className="muted">({a.nummer}{a.rolle ? `, ${a.rolle}` : ""}) · gestellt {dtFmt.format(new Date(a.erstellt))}</span></p>
            {a.grund && <p className="muted" style={{ margin: 0, fontSize: 14 }}>Grund: {a.grund}</p>}
            <div className="stats-grid">
              <ActionForm action={decideDeletion} submitLabel="Löschen und Zugang sperren" variant="danger" pendingLabel="Wird gelöscht …">
                <input type="hidden" name="id" value={a.id} />
                <input type="hidden" name="decision" value="approve" />
                <label className="check">
                  <input type="checkbox" name="confirm" required />
                  Endgültig: persönliche Daten löschen, Konto anonymisieren
                </label>
              </ActionForm>
              <ActionForm action={decideDeletion} submitLabel="Ablehnen" variant="secondary">
                <input type="hidden" name="id" value={a.id} />
                <input type="hidden" name="decision" value="reject" />
                <div className="field">
                  <label htmlFor={`note-${a.id}`}>Begründung (geht an die Person)</label>
                  <input id={`note-${a.id}`} name="note" required minLength={3} maxLength={500} />
                </div>
              </ActionForm>
            </div>
          </div>
        ))}
        {done.length > 0 && (
          <details>
            <summary className="muted" style={{ cursor: "pointer", fontSize: 14 }}>Erledigte Anträge ({done.length})</summary>
            <ul className="list">
              {done.map((a) => (
                <li key={a.id} className="list__row">
                  <span>{a.name} <span className="muted">({a.nummer})</span></span>
                  <span className="muted" style={{ fontSize: 13 }}>
                    {REQUEST_STATUS[a.status] ?? a.status}{a.entschieden ? ` am ${dtFmt.format(new Date(a.entschieden))}` : ""}{a.von ? ` von ${a.von}` : ""}{a.notiz ? ` – ${a.notiz}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}
        {o.offene_dateien > 0 && (
          <ActionForm action={retryPurge} submitLabel="Speicher aufräumen" variant="secondary">
            <p className="notice notice--warn" style={{ margin: 0 }}>{o.offene_dateien} Datei(en) gelöschter Konten liegen noch im Speicher.</p>
          </ActionForm>
        )}
      </section>

      <section className="card" aria-labelledby="h-einw">
        <h2 id="h-einw" className="card__title">Einwilligungen der Mitglieder</h2>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>„–“ heißt: noch nicht beantwortet. Bitte nur mit Einwilligung Fotos speichern.</p>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Name</th>
                {o.arten.filter((k) => k.active).map((k) => <th key={k.key} scope="col">{k.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {o.einwilligungen.length === 0 && <tr><td colSpan={1 + o.arten.length} className="muted">Noch keine aktiven Mitglieder.</td></tr>}
              {o.einwilligungen.map((p) => (
                <tr key={p.id}>
                  <td>{p.name || "–"}</td>
                  {o.arten.filter((k) => k.active).map((k) => (
                    <td key={k.key}>
                      {p.werte[k.key] === true ? <span className="chip chip--ok">Ja</span> : p.werte[k.key] === false ? <span className="chip chip--error">Nein</span> : <span className="muted">–</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {o.is_owner && (
          <details>
            <summary className="muted" style={{ cursor: "pointer", fontSize: 14 }}>Einwilligungen verwalten (Owner)</summary>
            {o.arten.map((k) => (
              <ActionForm key={k.key} action={saveConsentKind} submitLabel="Speichern" variant="secondary">
                <input type="hidden" name="key" value={k.key} />
                <div className="field"><label htmlFor={`l-${k.key}`}>Bezeichnung</label><input id={`l-${k.key}`} name="label" defaultValue={k.label} required maxLength={80} /></div>
                <div className="field"><label htmlFor={`d-${k.key}`}>Erklärung für Mitglieder</label><textarea id={`d-${k.key}`} name="description" defaultValue={k.description} maxLength={500} rows={2} /></div>
                <div className="field">
                  <label htmlFor={`a-${k.key}`}>Status</label>
                  <select id={`a-${k.key}`} name="active" defaultValue={k.active ? "on" : "off"}><option value="on">Wird abgefragt</option><option value="off">Ausgeblendet</option></select>
                </div>
              </ActionForm>
            ))}
            <ActionForm action={saveConsentKind} submitLabel="Neue Einwilligung anlegen">
              <div className="field"><label htmlFor="l-neu">Bezeichnung</label><input id="l-neu" name="label" required maxLength={80} placeholder="z. B. Name auf der Website" /></div>
              <div className="field"><label htmlFor="d-neu">Erklärung für Mitglieder</label><textarea id="d-neu" name="description" maxLength={500} rows={2} /></div>
            </ActionForm>
          </details>
        )}
      </section>

      <section className="card" aria-labelledby="h-fristen">
        <h2 id="h-fristen" className="card__title">Aufbewahrungsfristen</h2>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>Die Bereinigung läuft jede Nacht um 2:17 Uhr automatisch.</p>
        {o.is_owner ? (
          <ActionForm action={saveRetention} submitLabel="Fristen speichern">
            {o.fristen.map((f) => (
              <div key={f.key} className="toolbar" style={{ alignItems: "center" }}>
                <input type="hidden" name="key" value={f.key} />
                <div className="field" style={{ flex: "2 1 220px" }}>
                  <label htmlFor={`days-${f.key}`}>{f.label}</label>
                  <input id={`days-${f.key}`} name={`days_${f.key}`} type="number" min={7} max={3650} defaultValue={f.days} required />
                  <span className="muted" style={{ fontSize: 12 }}>{f.description} (Tage, zurzeit {daysLabel(f.days)})</span>
                </div>
                <label className="check"><input type="checkbox" name={`on_${f.key}`} defaultChecked={f.enabled} /> aktiv</label>
              </div>
            ))}
          </ActionForm>
        ) : (
          <ul className="list">
            {o.fristen.map((f) => <li key={f.key} className="list__row"><span>{f.label}</span><span>{f.enabled ? daysLabel(f.days) : "aus"}</span></li>)}
          </ul>
        )}
        {o.is_owner && <ActionForm action={runRetention} submitLabel="Bereinigung jetzt ausführen" variant="secondary" pendingLabel="Läuft …" />}
        {o.letzte_laeufe.length > 0 && (
          <details>
            <summary className="muted" style={{ cursor: "pointer", fontSize: 14 }}>Letzte Bereinigungen</summary>
            <ul className="list">
              {o.letzte_laeufe.map((l) => (
                <li key={l.zeit} className="list__row" style={{ flexDirection: "column", alignItems: "flex-start" }}>
                  <span>{dtFmt.format(new Date(l.zeit))} · {l.von ?? "automatisch"}</span>
                  <span className="muted" style={{ fontSize: 13 }}>{Object.entries(l.ergebnis).map(([k, v]) => `${ruleLabel.get(k) ?? k}: ${v}`).join(" · ")}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
    </>
  );
}
