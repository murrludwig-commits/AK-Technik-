import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { Field } from "@/components/form/Field";
import { Passkeys } from "@/components/security/Passkeys";
import { TotpSetup } from "@/components/security/TotpSetup";
import { requireUser } from "@/lib/auth";
import { getAuthSettings } from "@/lib/auth-settings";
import { createClient } from "@/lib/supabase/server";
import { deletePin, removeTotp, savePin } from "./actions";

export const metadata: Metadata = { title: "Sicherheit" };

export default function SecurityPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Security />
    </Suspense>
  );
}

async function Security() {
  await requireUser();
  const supabase = await createClient();
  const [{ data: factors }, { data: pin }, settings] = await Promise.all([
    supabase.auth.mfa.listFactors(),
    supabase.rpc("pin_status"),
    getAuthSettings(),
  ]);
  const totp = (factors?.totp ?? []).filter((f) => f.status === "verified");
  const pinState = pin as { enabled: boolean; minutes: number } | null;

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/profil">Profil</Link></p>
          <h1 className="page-title">Sicherheit</h1>
        </div>
      </header>

      <div className="grid">
        <section className="card" aria-labelledby="h-2fa">
          <h2 id="h-2fa" className="card__title">Zwei-Faktor-Anmeldung {totp.length > 0 ? <span className="chip chip--ok">an</span> : <span className="chip chip--neutral">aus</span>}</h2>
          <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
            Zusätzlich zum Passwort fragt die App nach einem Code aus einer App auf deinem Handy. Selbst wer dein Passwort kennt, kommt dann nicht in dein Konto.
            Der Server lässt ohne Code keinen Zugriff zu.
          </p>
          {totp.length > 0 ? (
            totp.map((f) => (
              <ActionForm key={f.id} action={removeTotp} submitLabel="Zwei-Faktor-Anmeldung ausschalten" variant="danger">
                <input type="hidden" name="factor" value={f.id} />
                <p style={{ margin: 0 }}>{f.friendly_name || "Authenticator-App"} · eingerichtet am {new Date(f.created_at).toLocaleDateString("de-DE")}</p>
                <label className="check"><input type="checkbox" name="confirm" required /> Ja, ausschalten</label>
              </ActionForm>
            ))
          ) : (
            <TotpSetup />
          )}
        </section>

        <section className="card" aria-labelledby="h-pin">
          <h2 id="h-pin" className="card__title">PIN-Sperre {pinState?.enabled ? <span className="chip chip--ok">an</span> : <span className="chip chip--neutral">aus</span>}</h2>
          <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
            Nach einer Weile ohne Benutzung sperrt sich die App auf diesem Gerät und lässt sich schnell mit deiner PIN entsperren – praktisch, wenn das Handy
            herumliegt. Nach 5 falschen Versuchen wirst du abgemeldet.
          </p>
          <ActionForm action={savePin} submitLabel={pinState?.enabled ? "PIN ändern" : "PIN einrichten"}>
            <Field label="PIN (4–8 Ziffern)" name="pin" type="password" inputMode="numeric" pattern="[0-9]{4,8}" autoComplete="new-password" required />
            <Field label="PIN wiederholen" name="pin_repeat" type="password" inputMode="numeric" pattern="[0-9]{4,8}" autoComplete="new-password" required />
            <div className="field">
              <label htmlFor="pin-min">Sperren nach</label>
              <select id="pin-min" name="minutes" defaultValue={String(pinState?.minutes ?? 5)}>
                {[1, 2, 5, 10, 15, 30, 60].map((m) => <option key={m} value={m}>{m} {m === 1 ? "Minute" : "Minuten"}</option>)}
              </select>
            </div>
          </ActionForm>
          {pinState?.enabled && <ActionForm action={deletePin} submitLabel="PIN-Sperre ausschalten" variant="secondary" />}
        </section>

        <section className="card" aria-labelledby="h-passkey">
          <h2 id="h-passkey" className="card__title">Passkeys (Face ID / Fingerabdruck)</h2>
          {settings.passkeys ? (
            <Passkeys url={process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""} publishableKey={process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? ""} />
          ) : (
            <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
              Anmelden ohne Passwort mit Face ID, Fingerabdruck oder Geräte-PIN ist vorbereitet. Es wird verfügbar, sobald der Owner Passkeys im
              Supabase-Projekt einschaltet.
            </p>
          )}
        </section>
      </div>
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>Angemeldete Geräte siehst und beendest du im <Link href="/profil">Profil unter „Meine Geräte“</Link>.</p>
    </>
  );
}
