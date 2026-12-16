import type { Metadata } from "next";
import Link from "next/link";
import { AuthCard } from "@/components/AuthCard";
import { Activation } from "./Activation";

export const metadata: Metadata = { title: "Konto aktivieren", robots: { index: false } };

export default function ActivatePage() {
  return (
    <AuthCard title="Konto aktivieren" subtitle="Deine E-Mail wurde von der AK-Leitung freigeschaltet">
      <Activation />
      <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
        Schon ein Passwort? <Link href="/anmelden">Zur Anmeldung</Link>
      </p>
    </AuthCard>
  );
}
