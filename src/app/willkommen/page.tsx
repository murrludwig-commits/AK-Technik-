import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AuthCard } from "@/components/AuthCard";
import { PageSkeleton } from "@/components/PageSkeleton";
import { requireUser } from "@/lib/auth";
import { needsClass } from "@/lib/class-check";

export const metadata: Metadata = { title: "Konto aktiviert" };

/** Bestätigung direkt nach „Konto aktivieren“. */
export default function WelcomePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Welcome />
    </Suspense>
  );
}

async function Welcome() {
  const user = await requireUser({ allowMissingClass: true });
  const p = user.profile;
  const kind = p.person_type === "lehrer" ? "Lehrer/in" : p.person_type === "schueler" ? "Schüler/in" : null;
  const next = needsClass(p) ? "/profil/klasse" : "/";
  return (
    <AuthCard title="Konto aktiviert" subtitle="Willkommen im AK Technik Center">
      <p role="status" className="notice notice--ok" style={{ margin: 0, fontSize: 16, lineHeight: 1.5 }}>
        <strong>Willkommen, {p.first_name || "du"}!</strong> Dein Konto ist aktiviert und du bist angemeldet.
      </p>
      <dl className="welcome-facts">
        <div><dt>Rolle</dt><dd>{user.role?.name ?? "–"}</dd></div>
        {kind && <div><dt>Art</dt><dd>{kind}</dd></div>}
        <div><dt>E-Mail</dt><dd>{p.email}</dd></div>
        <div><dt>Mitgliedsnummer</dt><dd>{p.member_number}</dd></div>
      </dl>
      <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
        Melde dich künftig mit deiner E-Mail und deinem Passwort an.
        {needsClass(p) && " Als Nächstes trägst du noch deine Klasse ein."}
      </p>
      <Link href={next} className="btn btn--primary" style={{ alignSelf: "flex-start" }}>
        {needsClass(p) ? "Weiter zur Klassen-Angabe" : "Los geht's"}
      </Link>
    </AuthCard>
  );
}
