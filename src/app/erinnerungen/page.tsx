import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { Field, SelectField } from "@/components/form/Field";
import { can, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { deleteReminder, saveReminder } from "./actions";

export const metadata: Metadata = { title: "Erinnerungen" };

const dt = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const AUD: Record<string, string> = { ich: "nur ich", team: "Team / Teilnehmende", alle: "alle Mitglieder" };
const OFF: Record<number, string> = { 10080: "1 Woche vorher", 2880: "2 Tage vorher", 1440: "1 Tag vorher", 180: "3 Stunden vorher", 60: "1 Stunde vorher", 30: "30 Minuten vorher", 15: "15 Minuten vorher" };

export default function RemindersPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Reminders />
    </Suspense>
  );
}

function nowIso(): string {
  return new Date().toISOString();
}

interface Row { id: string; title: string; note: string; remind_at: string; starts_at: string | null; offset_minutes: number | null; audience: string; auto: boolean; sent_at: string | null; order_id: string | null; event_id: string | null; created_by: string | null }

async function Reminders() {
  const user = await requireUser();
  const supabase = await createClient();
  const now = nowIso();
  const [{ data: open }, { data: sent }, { data: orders }, { data: events }] = await Promise.all([
    supabase.from("reminders").select("*").is("sent_at", null).order("remind_at").limit(200),
    supabase.from("reminders").select("*").not("sent_at", "is", null).order("sent_at", { ascending: false }).limit(20),
    can(user, "orders.view") || can(user, "orders.edit")
      ? supabase.from("orders").select("id, order_number, title, starts_at").gte("starts_at", now).not("status", "in", "(abgebrochen,abgeschlossen)").order("starts_at").limit(50)
      : Promise.resolve({ data: [] as { id: string; order_number: string; title: string; starts_at: string }[] }),
    can(user, "calendar.view")
      ? supabase.from("events").select("id, title, starts_at").is("order_id", null).eq("cancelled", false).gte("starts_at", now).order("starts_at").limit(50)
      : Promise.resolve({ data: [] as { id: string; title: string; starts_at: string }[] }),
  ]);
  const canAll = can(user, "messages.manage") || can(user, "orders.edit") || can(user, "calendar.edit");
  const editable = (r: Row) => r.created_by === user.id || (r.order_id ? can(user, "orders.edit") : r.event_id ? can(user, "calendar.edit") : false);
  const linkOf = (r: Row) => (r.order_id ? `/auftraege/${r.order_id}` : r.event_id ? `/kalender/${r.event_id}` : null);
  const rows = (open ?? []) as Row[];

  const form = (r?: Row) => (
    <ActionForm action={saveReminder} submitLabel={r ? "Ändern" : "Erinnerung anlegen"} variant={r ? "secondary" : "primary"}>
      {r && <input type="hidden" name="reminder_id" value={r.id} />}
      {!r && (
        <SelectField label="Gehört zu (optional)" name="ref" defaultValue="">
          <option value="">– eigene Erinnerung –</option>
          {(orders ?? []).map((o) => <option key={o.id} value={`o:${o.id}`}>Auftrag {o.order_number} · {o.title} ({dt.format(new Date(o.starts_at))})</option>)}
          {(events ?? []).map((e) => <option key={e.id} value={`e:${e.id}`}>Termin · {e.title} ({dt.format(new Date(e.starts_at))})</option>)}
        </SelectField>
      )}
      <div className="form__row">
        <Field label="Titel (leer = Name des Termins)" name="title" maxLength={160} defaultValue={r?.title ?? ""} />
        <SelectField label="Wann?" name="offset" defaultValue={r?.offset_minutes ? String(r.offset_minutes) : "frei"}>
          <option value="frei">Feste Zeit (unten)</option>
          {Object.entries(OFF).map(([k, l]) => <option key={k} value={k}>{l} (nur mit Termin)</option>)}
        </SelectField>
        <Field label="Feste Zeit" name="remind_at" type="datetime-local" defaultValue="" />
      </div>
      <div className="form__row">
        <SelectField label="An wen?" name="audience" defaultValue={r?.audience ?? ""}>
          <option value="">Standard (bei Terminen das Team, sonst nur ich)</option>
          <option value="ich">nur ich</option>
          <option value="team">Team / Teilnehmende</option>
          {canAll && <option value="alle">alle Mitglieder</option>}
        </SelectField>
        <Field label="Notiz (optional)" name="note" maxLength={300} defaultValue={r?.note ?? ""} />
      </div>
    </ActionForm>
  );

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>Mit dem Kalender verbunden</p>
          <h1 className="page-title">Erinnerungen</h1>
          <p className="muted" style={{ margin: 0 }}>Zu jedem Auftrag und Termin entstehen automatisch Erinnerungen 1 Woche, 1 Tag und 1 Stunde vorher. Sie werden zur richtigen Zeit verschickt – auch wenn die App geschlossen ist.</p>
        </div>
      </header>

      <section className="card" aria-labelledby="h-open">
        <h2 id="h-open" className="card__title">Geplant ({rows.length})</h2>
        {rows.length === 0 && <p className="muted">Keine geplanten Erinnerungen.</p>}
        <ul className="list">
          {rows.map((r) => {
            const href = linkOf(r);
            return (
              <li key={r.id} className="list__row" style={{ display: "block" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                  <span>
                    <strong>{dt.format(new Date(r.remind_at))}</strong> · {href ? <Link href={href}>{r.title}</Link> : r.title}
                    {r.note && <span className="muted"> – {r.note}</span>}
                  </span>
                  <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {r.offset_minutes !== null && OFF[r.offset_minutes] && <span className="chip chip--neutral">{OFF[r.offset_minutes]}</span>}
                    <span className="chip chip--info">{AUD[r.audience]}</span>
                    {r.auto && <span className="chip chip--neutral">automatisch</span>}
                  </span>
                </div>
                {editable(r) && (
                  <details style={{ marginTop: 6 }}>
                    <summary className="muted" style={{ cursor: "pointer", fontSize: 13 }}>Ändern oder löschen</summary>
                    {form(r)}
                    <ActionForm action={deleteReminder} submitLabel="Löschen" variant="danger">
                      <input type="hidden" name="reminder_id" value={r.id} />
                    </ActionForm>
                  </details>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="card" aria-labelledby="h-new">
        <h2 id="h-new" className="card__title">Neue Erinnerung</h2>
        {form()}
      </section>

      {(sent ?? []).length > 0 && (
        <section className="card" aria-labelledby="h-sent">
          <h2 id="h-sent" className="card__title">Zuletzt verschickt</h2>
          <ul className="list">
            {((sent ?? []) as Row[]).map((r) => (
              <li key={r.id} className="list__row"><span>{r.title}</span><span className="muted" style={{ fontSize: 13 }}>{dt.format(new Date(r.sent_at!))}</span></li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
