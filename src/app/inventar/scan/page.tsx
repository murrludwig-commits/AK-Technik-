import type { Metadata } from "next";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { can, requireUser } from "@/lib/auth";
import { InventarTabs } from "../InventarTabs";
import { Scanner } from "./Scanner";

export const metadata: Metadata = { title: "Scannen" };

export default function ScanPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Scan />
    </Suspense>
  );
}

async function Scan() {
  const user = await requireUser();
  if (!can(user, "inventory.view")) return <NoAccess permission="inventory.view" />;
  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>Inventar</p>
          <h1 className="page-title">Scannen</h1>
        </div>
      </header>
      <InventarTabs user={user} current="scan" />
      <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
        QR-Codes der Geräte, Barcodes mit Inventarnummer oder NFC-Tags (nur Android) öffnen direkt den Inventareintrag. Ausweise, Besucherausweise und andere Codes der App werden ebenfalls erkannt und passend geöffnet.
      </p>
      <Scanner canCheckBadges={can(user, "badges.manage")} />
    </>
  );
}
