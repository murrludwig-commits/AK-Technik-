import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/PageSkeleton";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Umfragen" };
const dtFmt = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

interface Poll { id: string; title: string; kind: string; anonymous: boolean; closes_at: string | null; closed_at: string | null; created_at: string }

export default function PollsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Polls />
    </Suspense>
  );
}

function isOpen(p: Poll, now: number): boolean {
  return !p.closed_at && (!p.closes_at || Date.parse(p.closes_at) > now);
}

async function Polls() {
  const user = await requireUser();
  const supabase = await createClient();
  const [{ data }, { data: mine }] = await Promise.all([
    supabase.from("polls").select("id, title, kind, anonymous, closes_at, closed_at, created_at").order("created_at", { ascending: false }).limit(100),
    supabase.from("poll_voters").select("poll_id").eq("user_id", user.id),
  ]);
  const polls = (data ?? []) as Poll[];
  const voted = new Set((mine ?? []).map((v) => v.poll_id));
  const now = Date.parse(new Date().toISOString());
  const open = polls.filter((p) => isOpen(p, now));
  const closed = polls.filter((p) => !isOpen(p, now));

  const row = (p: Poll) => (
    <li key={p.id} className="list__row">
      <span style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
        <Link href={`/umfragen/${p.id}`}><strong>{p.title}</strong></Link>
        <span className="muted" style={{ fontSize: 12 }}>
          {p.kind === "termin" ? "Terminfindung" : "Abstimmung"}{p.anonymous ? " · anonym" : ""}
          {p.closes_at && !p.closed_at ? ` · bis ${dtFmt.format(new Date(p.closes_at))}` : ""}
        </span>
      </span>
      {voted.has(p.id) ? <span className="chip chip--ok">abgestimmt</span> : isOpen(p, now) ? <span className="chip chip--warn">offen</span> : <span className="chip chip--neutral">beendet</span>}
    </li>
  );

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>Mitbestimmen</p>
          <h1 className="page-title">Umfragen</h1>
        </div>
        <Link className="btn btn--primary" href="/umfragen/neu">+ Neue Umfrage</Link>
      </header>
      <section className="card" aria-labelledby="h-offen">
        <h2 id="h-offen" className="card__title">Laufend ({open.length})</h2>
        {open.length === 0 && <p className="muted" style={{ margin: 0 }}>Gerade läuft keine Umfrage.</p>}
        <ul className="list">{open.map(row)}</ul>
      </section>
      {closed.length > 0 && (
        <section className="card" aria-labelledby="h-beendet">
          <h2 id="h-beendet" className="card__title">Beendet</h2>
          <ul className="list">{closed.map(row)}</ul>
        </section>
      )}
    </>
  );
}
