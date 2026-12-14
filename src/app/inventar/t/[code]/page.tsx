import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { can, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Gerät öffnen", robots: { index: false } };

/** Ziel von QR-Codes und NFC-Tags: öffnet das passende Gerät. */
export default function TagPage({ params }: { params: Promise<{ code: string }> }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Resolve params={params} />
    </Suspense>
  );
}

async function Resolve({ params }: { params: Promise<{ code: string }> }) {
  const user = await requireUser();
  if (!can(user, "inventory.view")) return <NoAccess permission="inventory.view" />;
  const { code } = await params;
  if (/^[A-Za-z0-9-]{1,64}$/.test(code)) {
    const supabase = await createClient();
    const { data: id } = await supabase.rpc("resolve_tag", { p_code: code });
    if (id) redirect(`/inventar/${id}`);
  }
  return (
    <section className="card" role="alert" style={{ maxWidth: 560 }}>
      <h1 className="page-title">Kein Gerät gefunden</h1>
      <p className="text-soft" style={{ margin: 0 }}>Zu diesem Code gibt es kein Gerät im Inventar.</p>
      <Link href="/inventar/scan" className="btn" style={{ alignSelf: "flex-start" }}>Erneut scannen</Link>
    </section>
  );
}
