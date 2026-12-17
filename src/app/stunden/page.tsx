import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/PageSkeleton";
import { requireUser } from "@/lib/auth";
import { HOURS_PERIODS, formatHours, isHoursPeriod, periodRange, placeBadge, type HoursPeriod } from "@/lib/hours";
import { createClient } from "@/lib/supabase/server";
import { berlinDay } from "@/lib/time";

export const metadata: Metadata = { title: "Stunden" };

type Search = Promise<{ zeitraum?: string; person?: string }>;
const dFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "Europe/Berlin" });

interface Row { user_id: string; name: string; auftraege: number; stunden_auftraege: number; stunden_aufgaben: number; gesamt: number; platz: number }
interface Detail { order_id: string; order_number: string; title: string; ends_at: string; task: string | null; hours: number; auto: boolean }

export default function HoursPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Hours searchParams={searchParams} />
    </Suspense>
  );
}

/** Anwesenheit & Stunden: Rangliste für alle, Einzelnachweis für sich selbst (Admins: für alle). */
async function Hours({ searchParams }: { searchParams: Search }) {
  const user = await requireUser();
  const sp = await searchParams;
  const period: HoursPeriod = isHoursPeriod(sp.zeitraum ?? "") ? (sp.zeitraum as HoursPeriod) : "schuljahr";
  const [from, to] = periodRange(period, berlinDay(new Date()));
  const supabase = await createClient();
  const { data: ranking, error } = await supabase.rpc("hours_ranking", { p_from: from, p_to: to });
  const rows = (ranking ?? []) as Row[];
  const person = sp.person && /^[0-9a-f-]{36}$/.test(sp.person) ? sp.person : user.id;
  // Fremde Nachweise prüft zusätzlich die Datenbank (nur Admins).
  const { data: detailRows, error: detailError } = await supabase.rpc("hours_detail", { p_user: person, p_from: from, p_to: to });
  const details = (detailRows ?? []) as Detail[];
  const isAdmin = user.isOwner || user.role?.key === "admin";
  const me = rows.find((r) => r.user_id === user.id);
  const personName = person === user.id ? "Meine Aufträge" : `Aufträge von ${rows.find((r) => r.user_id === person)?.name ?? "Mitglied"}`;
  const max = Math.max(1, ...rows.map((r) => Number(r.gesamt)));
  const link = (extra: Record<string, string>) => `/stunden?${new URLSearchParams({ zeitraum: period, ...extra }).toString()}`;

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>Anwesenheit</p>
          <h1 className="page-title">Stunden</h1>
        </div>
      </header>

      <div className="segmented" role="radiogroup" aria-label="Zeitraum" style={{ marginBottom: 16 }}>
        {(Object.keys(HOURS_PERIODS) as HoursPeriod[]).map((p) => (
          <Link key={p} role="radio" aria-checked={p === period} className={`segmented__opt${p === period ? " is-active" : ""}`} href={`/stunden?zeitraum=${p}`}>
            {HOURS_PERIODS[p]}
          </Link>
        ))}
      </div>

      {error && <p className="notice notice--warn">Die Rangliste ist nur für freigeschaltete Mitglieder sichtbar.</p>}

      {me && (
        <div className="hours-me card">
          <span className="hours-me__place" aria-label={`Platz ${me.platz}`}>{placeBadge(me.platz)}</span>
          <span style={{ display: "flex", flexDirection: "column" }}>
            <strong style={{ fontSize: 22 }}>{formatHours(me.gesamt)}</strong>
            <span className="muted" style={{ fontSize: 13 }}>
              {me.auftraege} {me.auftraege === 1 ? "Auftrag" : "Aufträge"} · {formatHours(me.stunden_auftraege)} Aufträge · {formatHours(me.stunden_aufgaben)} Aufgaben
            </span>
          </span>
        </div>
      )}

      <section className="card" aria-labelledby="h-rangliste">
        <h2 id="h-rangliste" className="card__title">Rangliste · {HOURS_PERIODS[period]}</h2>
        {rows.length === 0 && !error && <p className="muted" style={{ margin: 0 }}>In diesem Zeitraum sind noch keine Stunden erfasst. Stunden entstehen automatisch, wenn ein Auftrag abgeschlossen wird.</p>}
        <ol className="hours-rank">
          {rows.map((r) => (
            <li key={r.user_id} className={`hours-rank__row${r.user_id === user.id ? " is-me" : ""}`}>
              <span className="hours-rank__place">{placeBadge(r.platz)}</span>
              <span className="hours-rank__main">
                <span className="hours-rank__name">
                  {r.user_id === user.id || isAdmin ? (
                    <Link href={link({ person: r.user_id })}>{r.name}{r.user_id === user.id ? " (du)" : ""}</Link>
                  ) : r.name}
                </span>
                <span className="hours-rank__bar" aria-hidden="true"><span style={{ width: `${Math.round((Number(r.gesamt) / max) * 100)}%` }} /></span>
                <span className="muted" style={{ fontSize: 12 }}>{r.auftraege} {r.auftraege === 1 ? "Auftrag" : "Aufträge"}{Number(r.stunden_aufgaben) > 0 ? ` · ${formatHours(r.stunden_aufgaben)} Aufgaben` : ""}</span>
              </span>
              <strong className="hours-rank__sum">{formatHours(r.gesamt)}</strong>
            </li>
          ))}
        </ol>
      </section>

      <section className="card" aria-labelledby="h-nachweis">
        <h2 id="h-nachweis" className="card__title">{personName}</h2>
        {detailError && <p className="muted" style={{ margin: 0 }}>Den Einzelnachweis anderer Mitglieder sehen nur Admins.</p>}
        {!detailError && details.length === 0 && <p className="muted" style={{ margin: 0 }}>Keine abgeschlossenen Aufträge in diesem Zeitraum.</p>}
        <ul className="list">
          {details.map((d) => (
            <li key={d.order_id} className="list__row">
              <span style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
                <Link href={`/auftraege/${d.order_id}`}>{d.title}</Link>
                <span className="muted" style={{ fontSize: 12 }}>{d.order_number} · {dFmt.format(new Date(d.ends_at))}{d.task ? ` · ${d.task}` : ""}</span>
              </span>
              <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
                <strong>{formatHours(d.hours)}</strong>
                <span className="muted" style={{ fontSize: 11 }}>{d.auto ? "automatisch" : "bestätigt"}</span>
              </span>
            </li>
          ))}
        </ul>
        <p className="muted" style={{ margin: "8px 0 0", fontSize: 12, lineHeight: 1.5 }}>
          Beim Abschluss eines Auftrags bekommt jede eingeteilte Person (und die Leitung) die Zeit von Aufbau bis Abbau gutgeschrieben. Die Leitung kann die Stunden im Abschlussbericht korrigieren – dann steht dort „bestätigt“.
        </p>
      </section>
    </>
  );
}
