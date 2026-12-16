import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { AuthCard } from "@/components/AuthCard";
import { ActionForm } from "@/components/form/ActionForm";
import { Field } from "@/components/form/Field";
import { signOut } from "@/app/auth-actions";
import { getCurrentUser, needsSecondFactor } from "@/lib/auth";
import { verifySecondFactor } from "./actions";

export const metadata: Metadata = { title: "Bestätigungscode" };

export default function SecondFactorPage() {
  return (
    <AuthCard title="Bestätigungscode" subtitle="Zwei-Faktor-Anmeldung">
      <Suspense fallback={null}>
        <SecondFactor />
      </Suspense>
    </AuthCard>
  );
}

async function SecondFactor() {
  await connection();
  const user = await getCurrentUser();
  if (!user) redirect("/anmelden");
  if (!(await needsSecondFactor())) redirect("/");
  return (
    <>
      <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
        Öffne deine Authenticator-App (z. B. Google Authenticator, Microsoft Authenticator) und gib den 6-stelligen Code für „AK Technik Center“ ein.
      </p>
      <ActionForm action={verifySecondFactor} submitLabel="Bestätigen" pendingLabel="Wird geprüft …">
        <Field label="Code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required autoFocus />
      </ActionForm>
      <form action={signOut}>
        <button type="submit" className="btn">Abbrechen und abmelden</button>
      </form>
      <p className="muted" style={{ margin: 0, fontSize: 12 }}>Handy mit der App verloren? Der Owner oder ein Admin kann die Zwei-Faktor-Anmeldung für dich zurücksetzen.</p>
    </>
  );
}
