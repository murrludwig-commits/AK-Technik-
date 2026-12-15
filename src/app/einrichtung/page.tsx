import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { AuthCard } from "@/components/AuthCard";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { RegistrationFields } from "@/components/RegistrationFields";
import { registerOwner } from "@/app/auth-actions";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Einrichtung" };

export default function SetupPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Setup />
    </Suspense>
  );
}

async function Setup() {
  await connection();
  const supabase = await createClient();
  const { data: exists } = await supabase.rpc("owner_exists");

  if (exists !== false) {
    return (
      <AuthCard title="Bereits eingerichtet">
        <p className="text-soft" style={{ margin: 0 }}>
          Das AK Technik Center hat bereits einen Owner. Neue Konten gibt es nur per Einladung.
        </p>
        <Link href="/anmelden" className="btn btn--primary" style={{ alignSelf: "flex-start" }}>
          Zur Anmeldung
        </Link>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="System einrichten" subtitle="Ersteinrichtung">
      <p className="notice notice--info">
        Dieses erste Konto wird der <strong>Owner</strong>: dauerhaft mit allen Rechten. Danach ist diese Seite gesperrt.
      </p>
      <ActionForm action={registerOwner} submitLabel="Owner-Konto anlegen" pendingLabel="Wird angelegt …">
        <RegistrationFields withClass={false} />
      </ActionForm>
    </AuthCard>
  );
}
