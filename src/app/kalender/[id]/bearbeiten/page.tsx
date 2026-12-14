import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { EventForm } from "@/components/EventForm";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { can, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Termin bearbeiten" };

export default function EditEventPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <EditEvent params={params} />
    </Suspense>
  );
}

async function EditEvent({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, "calendar.edit")) return <NoAccess permission="calendar.edit" />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createClient();
  const [{ data: event }, { data: att }, { data: members }] = await Promise.all([
    supabase.from("events").select("*").eq("id", id).maybeSingle(),
    supabase.from("event_attendees").select("user_id").eq("event_id", id),
    supabase.rpc("active_members"),
  ]);
  if (!event) notFound();
  if (event.order_id) redirect(`/auftraege/${event.order_id}/bearbeiten`);
  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/kalender">Kalender</Link> / <Link href={`/kalender/${event.id}`}>{event.title}</Link></p>
          <h1 className="page-title">Termin bearbeiten</h1>
        </div>
      </header>
      <section className="card">
        <EventForm event={event} members={(members ?? []) as { id: string; name: string }[]} attendees={(att ?? []).map((a) => a.user_id)} />
      </section>
    </>
  );
}
