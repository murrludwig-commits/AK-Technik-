import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { requireUser } from "@/lib/auth";
import { REQUEST_STATUS, daysLabel } from "@/lib/privacy";
import { createClient } from "@/lib/supabase/server";
import { requestDeletion, saveConsents, withdrawDeletion } from "./actions";

export const metadata: Metadata = { title: "Datenschutz" };

interface MyPrivacy {
  einwilligungen: { key: string; label: string; description: string; granted: boolean | null; updated_at: string | null }[];
  antrag: { status: string; reason: string; note: string | null; created_at: string; decided_at: string | null } | null;
  fristen: { label: string; description: string; days: number; enabled: boolean }[];
  is_owner: boolean;
}

const dtFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" });

export default function PrivacyPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Privacy />
    </Suspense>
  );
}

async function Privacy() {
  await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_privacy");
  const d = data as MyPrivacy | null;

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/profil">Profil</Link></p>
          <h1 className="page-title">Datenschutz</h1>
        </div>
      </header>
      {error || !d ? (
        <p role="alert" className="notice notice--error">Die Datenschutz-Angaben konnten nicht geladen werden.</p>
      ) : (
        <div className="grid">
          <section className="card" aria-labelledby="h-export">
            <h2 id="h-export" className="card__title">Meine Daten herunterladen</h2>
            <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
              Du bekommst eine Datei mit allem, was das AK Technik Center über dich gespeichert hat: Profil, Einwilligungen, Aufträge,
              Aufgaben, eigene Nachrichten, Dateien, Ausleihen, Ausweis-Scans, Benachrichtigungen, KI-Gespräche und deine Aktionen im Protokoll.
            </p>
            <a className="btn" href="/profil/datenschutz/export" download>Daten herunterladen (JSON)</a>
          </section>

          <section className="card" aria-labelledby="h-einwilligungen">
            <h2 id="h-einwilligungen" className="card__title">Einwilligungen</h2>
            {d.einwilligungen.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>Zurzeit sind keine Einwilligungen nötig.</p>
            ) : (
              <ActionForm action={saveConsents} submitLabel="Einwilligungen speichern">
                {d.einwilligungen.map((c) => (
                  <div key={c.key}>
                    <input type="hidden" name="kind" value={c.key} />
                    <label className="check">
                      <input type="checkbox" name={`c_${c.key}`} defaultChecked={c.granted === true} />
                      <span><strong>{c.label}</strong>{c.description && <><br /><span className="muted" style={{ fontSize: 13 }}>{c.description}</span></>}</span>
                    </label>
                    {c.updated_at && <p className="muted" style={{ margin: "2px 0 0 28px", fontSize: 12 }}>Zuletzt geändert: {dtFmt.format(new Date(c.updated_at))}</p>}
                  </div>
                ))}
              </ActionForm>
            )}
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              Du kannst jede Einwilligung jederzeit zurücknehmen. Ob deine Telefonnummer sichtbar ist, stellst du im <Link href="/profil">Profil</Link> ein.
            </p>
          </section>

          <section className="card" aria-labelledby="h-loeschen">
            <h2 id="h-loeschen" className="card__title">Konto löschen lassen</h2>
            {d.is_owner ? (
              <p className="muted" style={{ margin: 0, fontSize: 14 }}>Das Owner-Konto kann nicht gelöscht werden. Übertrage die Owner-Rolle zuerst an eine andere Person.</p>
            ) : d.antrag?.status === "offen" ? (
              <>
                <p className="notice notice--info" style={{ margin: 0 }}>Dein Antrag vom {dtFmt.format(new Date(d.antrag.created_at))} wird geprüft.</p>
                <ActionForm action={withdrawDeletion} submitLabel="Antrag zurückziehen" variant="secondary" />
              </>
            ) : (
              <>
                {d.antrag && (
                  <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                    Letzter Antrag: {REQUEST_STATUS[d.antrag.status] ?? d.antrag.status}{d.antrag.note ? ` – ${d.antrag.note}` : ""}
                  </p>
                )}
                <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
                  Owner oder ein Admin prüft den Antrag. Danach werden Name, Kontakt, Foto, private Dateien, eigene Nachrichten,
                  KI-Gespräche und Einwilligungen gelöscht und dein Zugang dauerhaft gesperrt. Aufträge und Inventarverlauf bleiben für den AK
                  erhalten, zeigen dann aber „Gelöschtes Mitglied“.
                </p>
                <ActionForm action={requestDeletion} submitLabel="Löschung beantragen" variant="danger">
                  <div className="field">
                    <label htmlFor="reason">Grund (freiwillig)</label>
                    <textarea id="reason" name="reason" maxLength={500} rows={3} />
                  </div>
                  <label className="check">
                    <input type="checkbox" name="confirm" required />
                    Ich möchte mein Konto wirklich löschen lassen.
                  </label>
                </ActionForm>
              </>
            )}
          </section>

          <section className="card" aria-labelledby="h-fristen">
            <h2 id="h-fristen" className="card__title">Wie lange wird gespeichert?</h2>
            <ul className="list">
              {d.fristen.map((f) => (
                <li key={f.label} className="list__row" style={{ flexDirection: "column", alignItems: "flex-start", gap: 2 }}>
                  <strong>{f.label}: {f.enabled ? daysLabel(f.days) : "keine automatische Löschung"}</strong>
                  <span className="muted" style={{ fontSize: 13 }}>{f.description}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </>
  );
}
