import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { SelectField } from "@/components/form/Field";
import { can, requireUser } from "@/lib/auth";
import { AVAILABILITY_LABEL, historyLabel, MAX_CALL_PARTICIPANTS, type Availability } from "@/lib/calls";
import { createClient } from "@/lib/supabase/server";
import { setAvailability } from "./actions";

export const metadata: Metadata = { title: "Anrufe" };

const dtFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" });

interface HistoryRow {
  id: string; video: boolean; started_at: string; answered_at: string | null; ended_at: string | null;
  outgoing: boolean; my_state: string; title: string | null; others: string | null; conversation_id: string | null;
}

export default function CallsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Calls />
    </Suspense>
  );
}

async function Calls() {
  const user = await requireUser();
  if (!can(user, "chat.use")) return <NoAccess permission="chat.use" />;
  const supabase = await createClient();
  const [{ data: history }, { data: avail }] = await Promise.all([
    supabase.rpc("call_history"),
    supabase.from("call_availability").select("status").eq("user_id", user.id).maybeSingle(),
  ]);
  const status = (avail?.status ?? "erreichbar") as Availability;
  const rows = (history ?? []) as HistoryRow[];

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>Kommunikation</p>
          <h1 className="page-title">Anrufe</h1>
          <p className="muted" style={{ margin: 0 }}>Dein Status: <strong>{AVAILABILITY_LABEL[status]}</strong></p>
        </div>
        <Link className="btn" href="/chat">Zum Chat</Link>
      </header>

      <section className="card" aria-labelledby="h-status">
        <h2 id="h-status" className="card__title">Erreichbarkeit</h2>
        <ActionForm action={setAvailability} submitLabel="Status speichern">
          <SelectField label="Status" name="status" defaultValue={status}>
            <option value="erreichbar">Erreichbar – Anrufe klingeln</option>
            <option value="beschaeftigt">Beschäftigt – Anrufe klingeln, andere sehen „beschäftigt“</option>
            <option value="nicht_stoeren">Nicht stören – nichts klingelt, Anrufe landen als verpasst im Verlauf</option>
          </SelectField>
        </ActionForm>
      </section>

      <section className="card" aria-labelledby="h-start">
        <h2 id="h-start" className="card__title">So rufst du an</h2>
        <p className="muted" style={{ margin: 0, lineHeight: 1.5 }}>
          Öffne einen Einzelchat, eine Gruppe, einen Team- oder Auftragschat und tippe oben auf <strong>Anrufen</strong> oder <strong>Video</strong>.
          Gruppenanrufe gehen mit bis zu {MAX_CALL_PARTICIPANTS} Personen. Die Geräte verbinden sich direkt miteinander – in Netzen
          mit strenger Firewall (z. B. manches Schul-WLAN) klappt das nicht immer; dann hilft mobiles Internet.
        </p>
      </section>

      <section className="card" aria-labelledby="h-verlauf">
        <h2 id="h-verlauf" className="card__title">Verlauf</h2>
        {rows.length === 0 && <p className="muted" style={{ margin: 0 }}>Noch keine Anrufe.</p>}
        <ul className="call-history">
          {rows.map((c) => {
            const l = historyLabel(c);
            return (
              <li key={c.id} className={l.missed ? "is-missed" : undefined}>
                <div>
                  <strong>{c.title ?? c.others ?? "Anruf"}</strong>
                  <span className="muted">{c.video ? "Videoanruf" : "Anruf"} · {l.text}</span>
                  <span className="muted">{dtFmt.format(new Date(c.started_at))}</span>
                </div>
                <div className="call-history__actions">
                  {!c.ended_at && <Link className="btn btn--primary" href={`/anruf/${c.id}?annehmen=1`}>Beitreten</Link>}
                  {c.conversation_id && <Link className="btn" href={`/chat/${c.conversation_id}`}>Chat</Link>}
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}
