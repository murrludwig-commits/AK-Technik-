import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { PrintButton } from "@/components/PrintButton";
import { can, requireUser } from "@/lib/auth";
import { stepDay } from "@/lib/calendar";
import { exportParams, loadMonthExport } from "@/lib/calendar-export";
import { createClient } from "@/lib/supabase/server";
import { MonthImage } from "./MonthImage";

export const metadata: Metadata = { title: "Kalender exportieren" };
type Search = Promise<{ datum?: string; kal?: string }>;
const WEEKDAYS = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];

export default function ExportPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Export searchParams={searchParams} />
    </Suspense>
  );
}

/** Monat exportieren: Bild, Word, PDF (Drucken), iCal – plus Hinweis auf Abo und öffentlichen Kalender. */
async function Export({ searchParams }: { searchParams: Search }) {
  const user = await requireUser();
  if (!can(user, "calendar.view")) return <NoAccess permission="calendar.view" />;
  const sp = await searchParams;
  const { day, keys } = exportParams(sp.datum, sp.kal);
  const supabase = await createClient();
  const m = await loadMonthExport(supabase, day, keys);
  const q = (d: string) => `datum=${d}&kal=${keys.join(",")}`;

  return (
    <>
      <header className="page-header no-print">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href={`/kalender?ansicht=monat&${q(day)}`}>Kalender</Link></p>
          <h1 className="page-title">Exportieren: {m.title}</h1>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <Link className="btn" href={`/kalender/export?${q(stepDay("monat", day, -1))}`} aria-label="Vorheriger Monat">‹</Link>
          <Link className="btn" href={`/kalender/export?${q(stepDay("monat", day, 1))}`} aria-label="Nächster Monat">›</Link>
        </div>
      </header>

      <section className="card no-print" aria-labelledby="h-formate">
        <h2 id="h-formate" className="card__title">Herunterladen</h2>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <MonthImage data={m} />
          <a className="btn" href={`/kalender/export/word?${q(day)}`}>Word (.docx)</a>
          <PrintButton label="PDF / Drucken" />
          <a className="btn" href={`/kalender/ical?kal=${keys.join(",")}`}>iCal-Datei</a>
        </div>
        <p className="muted" style={{ margin: "10px 0 0", fontSize: 13, lineHeight: 1.5 }}>
          Bild zum Teilen (z. B. im Klassenchat), Word zum Weiterbearbeiten, PDF über „Drucken“ → „Als PDF speichern“ (Querformat).
          Termine dauerhaft aufs Handy: <Link href="/kalender/abo">Kalender-Abo</Link>. Für alle ohne Konto: <Link href="/termine">öffentlicher Kalender</Link>.
        </p>
      </section>

      <div className="print-month">
        <h2 className="print-month__title">AK Technik – {m.title}</h2>
        <table className="print-month__table">
          <thead><tr>{WEEKDAYS.map((w) => <th key={w} scope="col">{w}</th>)}</tr></thead>
          <tbody>
            {m.weeks.map((week) => (
              <tr key={week[0].day}>
                {week.map((d) => (
                  <td key={d.day} className={d.inMonth ? "" : "is-out"}>
                    <span className="print-month__num">{Number(d.day.slice(8))}</span>
                    {d.events.map((e, i) => (
                      <span key={i} className={`print-month__ev${e.cancelled ? " is-cancelled" : ""}`} style={{ borderLeftColor: e.color }}>
                        {e.time ? `${e.time} ` : ""}{e.title}
                      </span>
                    ))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted" style={{ fontSize: 11, marginTop: 6 }}>{m.calendars.map((c) => c.name).join(" · ")}</p>
      </div>
    </>
  );
}
