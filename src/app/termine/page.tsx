import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/PageSkeleton";
import { PrintButton } from "@/components/PrintButton";
import { kindLabel } from "@/lib/calendar";
import { createClient } from "@/lib/supabase/server";
import { addDays, berlinDay, berlinDayStart } from "@/lib/time";

export const metadata: Metadata = { title: "Termine des AK Technik" };

type Search = Promise<{ monat?: string }>;
interface PublicEvent { id: string; title: string; kind: string; location: string | null; starts_at: string; ends_at: string; all_day: boolean }

const monthFmt = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric", timeZone: "UTC" });
const dayFmt = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const tFmt = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export default function PublicCalendarPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PublicCalendar searchParams={searchParams} />
    </Suspense>
  );
}

/** Öffentlicher Kalender (ohne Anmeldung): nur Termine, die freigegeben wurden. Zeigt drei Monate. */
async function PublicCalendar({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const current = berlinDay(new Date()).slice(0, 7);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.monat ?? "") ? sp.monat! : current;
  const from = `${month}-01`;
  const to = `${shiftMonth(month, 3)}-01`;
  const supabase = await createClient();
  const { data } = await supabase.rpc("public_events", { p_from: berlinDayStart(from).toISOString(), p_to: berlinDayStart(to).toISOString() });
  const events = (data ?? []) as PublicEvent[];

  const months = [0, 1, 2].map((i) => shiftMonth(month, i));
  const byMonth = new Map<string, Map<string, PublicEvent[]>>();
  for (const e of events) {
    const d = berlinDay(new Date(e.starts_at));
    const key = d < from ? from : d;
    const m = byMonth.get(key.slice(0, 7)) ?? new Map<string, PublicEvent[]>();
    m.set(key, [...(m.get(key) ?? []), e]);
    byMonth.set(key.slice(0, 7), m);
  }

  return (
    <div className="public-cal">
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>AK Technik</p>
          <h1 className="page-title">Termine</h1>
        </div>
        <div className="no-print" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link className="btn" href={`/termine?monat=${shiftMonth(month, -3)}`} aria-label="Frühere Termine">‹</Link>
          {month !== current && <Link className="btn" href="/termine">Heute</Link>}
          <Link className="btn" href={`/termine?monat=${shiftMonth(month, 3)}`} aria-label="Spätere Termine">›</Link>
          <PrintButton label="Drucken / PDF" />
        </div>
      </header>

      {months.map((m) => {
        const days = [...(byMonth.get(m)?.entries() ?? [])].sort((a, b) => a[0].localeCompare(b[0]));
        return (
          <section key={m} className="card" aria-labelledby={`h-${m}`}>
            <h2 id={`h-${m}`} className="card__title">{monthFmt.format(new Date(`${m}-01T00:00:00Z`))}</h2>
            {days.length === 0 && <p className="muted" style={{ margin: 0 }}>Keine öffentlichen Termine.</p>}
            <ul className="list">
              {days.flatMap(([d, list]) =>
                list.map((e) => {
                  const lastDay = addDays(berlinDay(new Date(new Date(e.ends_at).getTime() - 1)), 0);
                  const multi = lastDay > d;
                  return (
                    <li key={e.id} className="list__row public-cal__row">
                      <span className="public-cal__date">{dayFmt.format(new Date(`${d}T00:00:00Z`))}{multi ? ` – ${dayFmt.format(new Date(`${lastDay}T00:00:00Z`))}` : ""}</span>
                      <span style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
                        <strong>{e.title}</strong>
                        <span className="muted" style={{ fontSize: 13 }}>
                          {e.all_day ? "ganztägig" : `${tFmt.format(new Date(e.starts_at))} – ${tFmt.format(new Date(e.ends_at))} Uhr`}
                          {e.location ? ` · ${e.location}` : ""}
                          {e.kind !== "eigener" && e.kind !== "auftrag" ? ` · ${kindLabel(e.kind)}` : ""}
                        </span>
                      </span>
                    </li>
                  );
                }),
              )}
            </ul>
          </section>
        );
      })}
      <p className="muted" style={{ fontSize: 12 }}>Stand: {new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" }).format(new Date())}</p>
    </div>
  );
}
