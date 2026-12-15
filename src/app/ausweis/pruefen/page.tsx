import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { Field } from "@/components/form/Field";
import { can, requireUser } from "@/lib/auth";
import { checkNumber } from "../actions";
import { BadgeScanner } from "./BadgeScanner";

export const metadata: Metadata = { title: "Ausweise prüfen" };

export default function CheckPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Check />
    </Suspense>
  );
}

async function Check() {
  const user = await requireUser();
  if (!can(user, "badges.manage")) return <NoAccess permission="badges.manage" />;
  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/ausweis">Ausweis</Link></p>
          <h1 className="page-title">Ausweise prüfen</h1>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Link href="/ausweis/protokoll" className="btn">Scanprotokoll</Link>
          <Link href="/ausweis/verwaltung" className="btn">Verwaltung</Link>
        </div>
      </header>
      <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
        Scanne den QR-Code auf dem Handy der Person, auf der gedruckten Karte oder auf dem Besucher-Handy. Die Gültigkeit wird beim Server geprüft und jeder Scan protokolliert.
        Nach dem Ergebnis geht es mit „Nächsten Ausweis prüfen“ direkt weiter.
      </p>
      <BadgeScanner />
      <section className="card" aria-labelledby="h-manuell">
        <h2 id="h-manuell" className="card__title">Nummer eingeben</h2>
        <p className="muted" style={{ marginTop: 0, fontSize: 14 }}>Wenn der Code nicht lesbar ist: Kartennummer (z. B. K-00012) oder Mitgliedsnummer (z. B. AKT-0012).</p>
        <ActionForm action={checkNumber} submitLabel="Prüfen" pendingLabel="Wird geprüft …" variant="secondary">
          <Field label="Karten- oder Mitgliedsnummer" name="number" required maxLength={20} autoComplete="off" inputMode="text" />
        </ActionForm>
      </section>
    </>
  );
}
