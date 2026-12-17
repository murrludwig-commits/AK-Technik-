import type { Metadata } from "next";
import Link from "next/link";
import { FileAttachments } from "@/components/files/FileAttachments";
import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { can, requireUser } from "@/lib/auth";
import { CALENDARS, kindLabel } from "@/lib/calendar";
import { createClient } from "@/lib/supabase/server";
import { addDays, berlinDay } from "@/lib/time";
import { deleteEvent, respondEvent, setEventPublic } from "../actions";

export const metadata: Metadata = { title: "Termin" };

const dtFmt = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const dFmt = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

const NOTICES: Record<string, string> = { gespeichert: "Termin gespeichert.", zugesagt: "Du hast zugesagt.", abgesagt: "Du hast abgesagt." };
const RESPONSE: Record<string, [string, string]> = { offen: ["offen", "chip--neutral"], zugesagt: ["zugesagt", "chip--ok"], abgesagt: ["abgesagt", "chip--error"] };

type Search = Promise<{ ok?: string }>;

export default function EventPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <EventDetail params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function EventDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  const user = await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const notice = NOTICES[(await searchParams).ok ?? ""];
  const supabase = await createClient();
  const { data: event } = await supabase.from("events").select("*").eq("id", id).maybeSingle();
  if (!event) return can(user, "calendar.view") ? notFound() : <NoAccess permission="calendar.view" />;
  if (event.order_id) redirect(`/auftraege/${event.order_id}`);

  const [{ data: att }, { data: members }] = await Promise.all([
    supabase.from("event_attendees").select("user_id, response").eq("event_id", id),
    supabase.rpc("active_members"),
  ]);
  const names = new Map(((members ?? []) as { id: string; name: string }[]).map((m) => [m.id, m.name]));
  const mine = (att ?? []).find((a) => a.user_id === user.id);
  const cal = CALENDARS.find((c) => c.key === event.calendar_key);
  const when = event.all_day
    ? (() => {
        const first = berlinDay(new Date(event.starts_at));
        const last = addDays(berlinDay(new Date(event.ends_at)), -1);
        return first === last ? `${dFmt.format(new Date(`${first}T00:00:00Z`))} (ganztägig)` : `${dFmt.format(new Date(`${first}T00:00:00Z`))} – ${dFmt.format(new Date(`${last}T00:00:00Z`))}`;
      })()
    : `${dtFmt.format(new Date(event.starts_at))} – ${new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }).format(new Date(event.ends_at))}`;

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/kalender">Kalender</Link> / {cal?.name}</p>
          <h1 className="page-title">{event.title}</h1>
          {event.is_public && <span className="chip chip--ok" style={{ marginTop: 6, display: "inline-block" }}>Öffentlich im Kalender</span>}
        </div>
        {can(user, "calendar.edit") && (
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <Link href={`/kalender/${event.id}/bearbeiten`} className="btn">Bearbeiten</Link>
            <ActionForm action={setEventPublic} submitLabel={event.is_public ? "Nicht mehr öffentlich" : "Öffentlich zeigen"} variant="secondary">
              <input type="hidden" name="event_id" value={event.id} />
              <input type="hidden" name="public" value={event.is_public ? "0" : "1"} />
            </ActionForm>
            <ActionForm action={deleteEvent} submitLabel="Löschen" variant="danger">
              <input type="hidden" name="event_id" value={event.id} />
            </ActionForm>
          </div>
        )}
      </header>
      {notice && <p role="status" className="notice notice--ok">{notice}</p>}

      <div className="grid">
        <section className="card" aria-labelledby="h-termin">
          <h2 id="h-termin" className="card__title">Termin</h2>
          <dl className="dl">
            <div><dt>Wann</dt><dd>{when}</dd></div>
            <div><dt>Art</dt><dd>{kindLabel(event.kind)}</dd></div>
            <div><dt>Ort</dt><dd>{event.location ?? "–"}</dd></div>
            <div><dt>Kalender</dt><dd><span className="cal-dot" style={{ background: cal?.color, borderColor: cal?.color, marginRight: 6 }} />{cal?.name}</dd></div>
          </dl>
          {event.description && <p className="text-soft" style={{ margin: 0, whiteSpace: "pre-line" }}>{event.description}</p>}
        </section>

        <section className="card" aria-labelledby="h-teilnehmende">
          <h2 id="h-teilnehmende" className="card__title">Teilnehmende</h2>
          {mine && (
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <ActionForm action={respondEvent} submitLabel="Zusagen" variant={mine.response === "zugesagt" ? "secondary" : "primary"}>
                <input type="hidden" name="event_id" value={event.id} />
                <input type="hidden" name="response" value="zugesagt" />
              </ActionForm>
              <ActionForm action={respondEvent} submitLabel="Absagen" variant="danger">
                <input type="hidden" name="event_id" value={event.id} />
                <input type="hidden" name="response" value="abgesagt" />
              </ActionForm>
            </div>
          )}
          {(att ?? []).length === 0 && <p className="muted" style={{ margin: 0 }}>Niemand eingeladen.</p>}
          <ul className="list">
            {(att ?? []).map((a) => (
              <li key={a.user_id} className="list__row">
                <span>{a.user_id === user.id ? "Du" : names.get(a.user_id) ?? "Mitglied"}</span>
                <span className={`chip ${RESPONSE[a.response][1]}`}>{RESPONSE[a.response][0]}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* Bei Auftrags-Terminen gehören Dateien zum Auftrag (die Termine werden dort neu erzeugt). */}
      {!event.order_id && (
        <Suspense fallback={null}>
          <FileAttachments kind="event" id={event.id} user={user} />
        </Suspense>
      )}
    </>
  );
}
