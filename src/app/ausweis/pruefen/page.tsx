import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { can, requireUser } from "@/lib/auth";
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
      </header>
      <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
        Scanne den QR-Code auf dem Handy der Person. Die Gültigkeit wird beim Server geprüft und jeder Scan protokolliert.
      </p>
      <BadgeScanner />
    </>
  );
}
