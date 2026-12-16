import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { AuthCard } from "@/components/AuthCard";
import { ActionForm } from "@/components/form/ActionForm";
import { Field } from "@/components/form/Field";
import { signIn } from "@/app/auth-actions";
import { LoginExtras } from "@/components/security/LoginExtras";
import { getAuthSettings } from "@/lib/auth-settings";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Anmelden" };

export default function LoginPage() {
  return (
    <AuthCard title="Anmelden" subtitle="Willkommen zurück">
      <ActionForm action={signIn} submitLabel="Anmelden" pendingLabel="Anmeldung läuft …">
        <Field label="E-Mail-Adresse" name="email" type="email" autoComplete="email" required />
        <Field label="Passwort" name="password" type="password" autoComplete="current-password" required />
      </ActionForm>
      <Suspense fallback={null}>
        <Extras />
      </Suspense>
      <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
        Noch kein Konto? Der Zugang erfolgt per Einladung durch den Owner oder einen Administrator.
      </p>
      <p className="notice notice--info" style={{ margin: 0 }}>
        Zum ersten Mal hier und deine E-Mail wurde freigeschaltet? <Link href="/aktivieren">Konto aktivieren</Link>
      </p>
      <Suspense fallback={null}>
        <SetupHint />
      </Suspense>
    </AuthCard>
  );
}

/** Hinweis auf die Ersteinrichtung, solange es noch keinen Owner gibt. */
async function SetupHint() {
  await connection();
  const supabase = await createClient();
  const { data: exists } = await supabase.rpc("owner_exists");
  if (exists !== false) return null;
  return (
    <p className="notice notice--info">
      Das System ist noch nicht eingerichtet. <Link href="/einrichtung">Jetzt als Owner einrichten</Link>
    </p>
  );
}

/** Google, Apple und Passkey – nur, wenn im Supabase-Projekt eingeschaltet. */
async function Extras() {
  await connection();
  const s = await getAuthSettings();
  return (
    <LoginExtras url={process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""} publishableKey={process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? ""}
      google={s.google} apple={s.apple} passkeys={s.passkeys} />
  );
}
