import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { can, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getSystemState } from "@/lib/system-state";
import { setFeature, setMode } from "./actions";

export const metadata: Metadata = { title: "Systemsteuerung" };

export default function ControlPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Control />
    </Suspense>
  );
}

async function Control() {
  const user = await requireUser();
  if (!can(user, "system.view")) return <NoAccess permission="system.view" />;
  const supabase = await createClient();
  const [state, { data: features }] = await Promise.all([getSystemState(), supabase.rpc("feature_list")]);
  const list = (features ?? []) as { key: string; label: string; description: string; enabled: boolean }[];
  const owner = user.isOwner;

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/system">System</Link></p>
          <h1 className="page-title">Systemsteuerung</h1>
        </div>
      </header>
      {!owner && <p className="notice notice--info" style={{ margin: 0 }}>Schalten kann nur der Owner. Du siehst den aktuellen Zustand.</p>}

      <div className="grid">
        <section className="card" aria-labelledby="h-wartung">
          <h2 id="h-wartung" className="card__title">Wartungsmodus {state?.maintenance && <span className="chip chip--warn">an</span>}</h2>
          <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
            Nur Owner und Admins können die App nutzen. Alle anderen sehen eine Wartungsseite mit deinem Hinweis; der Server lehnt ihre Aktionen ab.
            Angemeldete Mitglieder bleiben angemeldet.
          </p>
          {owner && (
            <ActionForm action={setMode} submitLabel={state?.maintenance ? "Wartungsmodus ausschalten" : "Wartungsmodus einschalten"} variant={state?.maintenance ? "primary" : "secondary"}>
              <input type="hidden" name="mode" value="maintenance" />
              <input type="hidden" name="on" value={state?.maintenance ? "false" : "true"} />
              {!state?.maintenance && (
                <div className="field">
                  <label htmlFor="m-msg">Hinweis für alle (freiwillig)</label>
                  <input id="m-msg" name="message" maxLength={500} placeholder="z. B. Update bis 18 Uhr" />
                </div>
              )}
            </ActionForm>
          )}
        </section>

        <section className="card" aria-labelledby="h-notfall">
          <h2 id="h-notfall" className="card__title">Notfallmodus {state?.emergency && <span className="chip chip--error">an</span>}</h2>
          <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
            Für einen Sicherheitsvorfall (z. B. verlorenes Admin-Handy, Missbrauch): wie der Wartungsmodus, zusätzlich werden alle Mitglieder sofort
            abgemeldet. Bereits ausgegebene Zugangsschlüssel laufen spätestens nach einer Stunde ab; Aktionen lehnt der Server sofort ab.
          </p>
          {owner && (
            <ActionForm action={setMode} submitLabel={state?.emergency ? "Notfallmodus beenden" : "Notfallmodus einschalten"} variant={state?.emergency ? "primary" : "danger"}>
              <input type="hidden" name="mode" value="emergency" />
              <input type="hidden" name="on" value={state?.emergency ? "false" : "true"} />
              {!state?.emergency && (
                <>
                  <div className="field">
                    <label htmlFor="e-msg">Hinweis für alle (freiwillig)</label>
                    <input id="e-msg" name="message" maxLength={500} />
                  </div>
                  <label className="check"><input type="checkbox" name="confirm" required /> Alle Mitglieder jetzt abmelden</label>
                </>
              )}
            </ActionForm>
          )}
        </section>
      </div>

      <section className="card" aria-labelledby="h-funktionen">
        <h2 id="h-funktionen" className="card__title">Funktionen an- und ausschalten</h2>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          Eine abgeschaltete Funktion verschwindet für alle außer dem Owner aus dem Menü, und der Server verweigert die zugehörigen Rechte. Daten bleiben erhalten.
        </p>
        <ul className="list">
          {list.map((f) => (
            <li key={f.key} className="list__row" style={{ alignItems: "center", gap: 12 }}>
              <span style={{ flex: 1 }}>
                <strong>{f.label}</strong> {f.enabled ? <span className="chip chip--ok">an</span> : <span className="chip chip--error">aus</span>}
                <br /><span className="muted" style={{ fontSize: 13 }}>{f.description}</span>
              </span>
              {owner && (
                <ActionForm action={setFeature} submitLabel={f.enabled ? "Ausschalten" : "Einschalten"} variant="secondary" className="form form--inline">
                  <input type="hidden" name="key" value={f.key} />
                  <input type="hidden" name="on" value={f.enabled ? "false" : "true"} />
                </ActionForm>
              )}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
