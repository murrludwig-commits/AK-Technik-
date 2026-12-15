import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AuthCard } from "@/components/AuthCard";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { RegistrationFields } from "@/components/RegistrationFields";
import { registerWithInvitation } from "@/app/auth-actions";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Einladung", robots: { index: false } };

export default function InvitationPage({ params }: { params: Promise<{ token: string }> }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Invitation params={params} />
    </Suspense>
  );
}

async function Invitation({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const valid = /^[0-9a-f]{48}$/.test(token);
  const supabase = await createClient();
  const { data } = valid ? await supabase.rpc("check_invitation", { p_token: token }) : { data: null };
  const inv = data as { valid?: boolean; role?: string } | null;

  if (!inv?.valid) {
    return (
      <AuthCard title="Einladung ungültig">
        <p className="text-soft" style={{ margin: 0 }}>
          Diese Einladung ist abgelaufen, wurde widerrufen oder schon benutzt. Bitte frage nach einer neuen Einladung.
        </p>
        <Link href="/anmelden" className="btn" style={{ alignSelf: "flex-start" }}>
          Zur Anmeldung
        </Link>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Konto erstellen" subtitle="Du wurdest eingeladen">
      <p className="notice notice--info">
        Du wurdest als <strong>{inv.role}</strong> eingeladen. Die Einladung kann nur einmal verwendet werden.
      </p>
      <ActionForm action={registerWithInvitation} submitLabel="Konto erstellen" pendingLabel="Wird erstellt …">
        <input type="hidden" name="token" value={token} />
        <RegistrationFields withClass />
      </ActionForm>
    </AuthCard>
  );
}
