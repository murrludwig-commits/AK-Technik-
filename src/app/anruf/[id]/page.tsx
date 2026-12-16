import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { can, requireUser } from "@/lib/auth";
import { requireSupabaseConfig } from "@/lib/env";
import { getCallState } from "@/app/anrufe/actions";
import { CallRoom } from "./CallRoom";

export const metadata: Metadata = { title: "Anruf" };

export default function CallPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ annehmen?: string }> }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Call params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Call({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ annehmen?: string }> }) {
  const user = await requireUser();
  if (!can(user, "chat.use")) return <NoAccess permission="chat.use" />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const sp = await searchParams;
  const r = await getCallState(id);
  if (!r.ok) {
    return (
      <section className="card">
        <h1 className="page-title">Anruf nicht gefunden</h1>
        <p className="muted">{r.error}</p>
        <Link className="btn" href="/anrufe">Zum Anrufverlauf</Link>
      </section>
    );
  }
  const { url, publishableKey } = requireSupabaseConfig();
  return <CallRoom initial={r.data} me={user.id} autoAccept={sp.annehmen === "1"} supabaseUrl={url} supabaseKey={publishableKey} />;
}
