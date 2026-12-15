import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { EventForm } from "@/components/EventForm";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { can, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Neuer Termin" };

export default function NewEventPage({ searchParams }: { searchParams: Promise<{ datum?: string }> }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewEvent searchParams={searchParams} />
    </Suspense>
  );
}

async function NewEvent({ searchParams }: { searchParams: Promise<{ datum?: string }> }) {
  const user = await requireUser();
  if (!can(user, "calendar.edit")) return <NoAccess permission="calendar.edit" />;
  const { datum = "" } = await searchParams;
  const supabase = await createClient();
  const { data: members } = await supabase.rpc("active_members");
  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/kalender">Kalender</Link></p>
          <h1 className="page-title">Neuer Termin</h1>
        </div>
      </header>
      <p className="muted" style={{ margin: 0, fontSize: 14 }}>Für Veranstaltungen mit Technik bitte einen <Link href="/auftraege/neu">Auftrag</Link> anlegen – er erscheint automatisch im Kalender.</p>
      <section className="card">
        <EventForm members={(members ?? []) as { id: string; name: string }[]} defaultDay={/^\d{4}-\d{2}-\d{2}$/.test(datum) ? datum : undefined} />
      </section>
    </>
  );
}
