import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { berlinDay } from "@/lib/time";
import { closePoll, deletePoll, votePoll } from "../actions";

export const metadata: Metadata = { title: "Umfrage" };
const dtFmt = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "2-digit", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

interface Option { id: string; label: string; starts_at: string | null; stimmen: number; meine: boolean; namen: string[] }
interface Results { teilnehmer: number; mitglieder: number; abgestimmt: boolean; offen: boolean; optionen: Option[] }

export default function PollPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PollDetail params={params} />
    </Suspense>
  );
}

async function PollDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createClient();
  const { data: poll } = await supabase.from("polls").select("*").eq("id", id).maybeSingle();
  if (!poll) notFound();
  const { data } = await supabase.rpc("poll_results", { p_poll: id });
  const r = data as Results;
  const isAdmin = user.isOwner || user.role?.key === "admin";
  const canManage = poll.created_by === user.id || isAdmin;
  const max = Math.max(1, ...r.optionen.map((o) => o.stimmen));
  const best = r.optionen.filter((o) => o.stimmen === max && o.stimmen > 0);
  const canVote = r.offen && !(poll.anonymous && r.abgestimmt);
  const type = poll.multiple ? "checkbox" : "radio";

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/umfragen">Umfragen</Link> / {poll.kind === "termin" ? "Terminfindung" : "Abstimmung"}{poll.anonymous ? " · anonym" : ""}</p>
          <h1 className="page-title">{poll.title}</h1>
        </div>
      </header>
      {poll.description && <p style={{ marginTop: 0, whiteSpace: "pre-line" }}>{poll.description}</p>}
      <p className="muted" style={{ fontSize: 14 }}>
        {r.teilnehmer} von {r.mitglieder} Mitgliedern haben abgestimmt
        {poll.closes_at && r.offen ? ` · läuft bis ${dtFmt.format(new Date(poll.closes_at))} Uhr` : ""}
        {!r.offen ? " · beendet" : ""}
      </p>

      {poll.anonymous && r.abgestimmt && (
        <p role="status" className="notice notice--ok">Du hast anonym abgestimmt. Deine Stimme ist ohne Namen gespeichert.</p>
      )}
      {canVote && (
        <section className="card" aria-labelledby="h-abstimmen">
          <h2 id="h-abstimmen" className="card__title">{r.abgestimmt ? "Stimme ändern" : "Abstimmen"}</h2>
          <ActionForm action={votePoll} submitLabel={r.abgestimmt ? "Stimme ändern" : "Abstimmen"} pendingLabel="…">
            <input type="hidden" name="poll_id" value={poll.id} />
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>{poll.kind === "termin" ? "Kreuze alle Termine an, an denen du kannst." : poll.multiple ? "Mehrere Antworten möglich." : "Eine Antwort wählen."}</p>
            <div className="poll-choices">
              {r.optionen.map((o) => (
                <label key={o.id} className="check poll-choice">
                  <input type={type} name="option" value={o.id} defaultChecked={o.meine} required={type === "radio"} />
                  <span>{o.starts_at ? <><strong>{dtFmt.format(new Date(o.starts_at))} Uhr</strong>{o.label && !o.label.includes(":") ? ` – ${o.label}` : ""}</> : o.label}</span>
                </label>
              ))}
            </div>
            {poll.anonymous && <p className="muted" style={{ margin: 0, fontSize: 12 }}>Anonym: Deine Stimme wird ohne Namen gespeichert und kann danach nicht mehr geändert werden.</p>}
          </ActionForm>
        </section>
      )}

      <section className="card" aria-labelledby="h-ergebnis">
        <h2 id="h-ergebnis" className="card__title">Ergebnis</h2>
        <ul className="poll-results">
          {r.optionen.map((o) => (
            <li key={o.id} className={best.some((b) => b.id === o.id) ? "is-best" : ""}>
              <div className="poll-results__head">
                <span>{o.starts_at ? `${dtFmt.format(new Date(o.starts_at))} Uhr` : o.label}{o.meine ? " ✓" : ""}</span>
                <strong>{o.stimmen}</strong>
              </div>
              <span className="hours-rank__bar" aria-hidden="true"><span style={{ width: `${Math.round((o.stimmen / max) * 100)}%` }} /></span>
              {o.namen.length > 0 && <span className="muted" style={{ fontSize: 12 }}>{o.namen.join(", ")}</span>}
            </li>
          ))}
        </ul>
        {poll.kind === "termin" && best.length > 0 && best[0].starts_at && isAdmin && (
          <p style={{ margin: "10px 0 0" }}>
            <Link className="btn" href={`/kalender/neu?datum=${berlinDay(new Date(best[0].starts_at))}`}>Besten Termin in den Kalender eintragen</Link>
          </p>
        )}
      </section>

      {canManage && (
        <section className="card" aria-labelledby="h-verwalten">
          <h2 id="h-verwalten" className="card__title">Verwalten</h2>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            {r.offen && (
              <ActionForm action={closePoll} submitLabel="Umfrage beenden" pendingLabel="…" variant="secondary">
                <input type="hidden" name="poll_id" value={poll.id} />
              </ActionForm>
            )}
            <ActionForm action={deletePoll} submitLabel="Umfrage löschen" pendingLabel="…" variant="danger">
              <input type="hidden" name="poll_id" value={poll.id} />
            </ActionForm>
          </div>
        </section>
      )}
    </>
  );
}
