import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { PrintButton } from "@/components/PrintButton";
import { BarList, Columns } from "@/components/stats/Charts";
import { can, requireUser } from "@/lib/auth";
import { conditionLabel, formatEuro } from "@/lib/inventory";
import { statusLabel } from "@/lib/orders";
import { dateLong, hours, monthShort, reportTitle } from "@/lib/stats";
import { loadStats } from "@/lib/stats-data";

export const metadata: Metadata = { title: "Bericht" };

type Search = Promise<{ zeitraum?: string; von?: string; bis?: string }>;

export default function ReportPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Report searchParams={searchParams} />
    </Suspense>
  );
}

function Rows({ rows }: { rows: [string, string | number][] }) {
  return (
    <table className="table">
      <tbody>
        {rows.map(([k, v]) => (
          <tr key={k}><th scope="row" style={{ fontWeight: 500 }}>{k}</th><td style={{ textAlign: "right" }}>{typeof v === "number" ? v.toLocaleString("de-DE") : v}</td></tr>
        ))}
      </tbody>
    </table>
  );
}

async function Report({ searchParams }: { searchParams: Search }) {
  const user = await requireUser();
  if (!can(user, "stats.view")) return <NoAccess permission="stats.view" />;
  const sp = await searchParams;
  const { period, stats: s, error } = await loadStats(sp.zeitraum, sp.von, sp.bis);
  const back = `/statistik?${new URLSearchParams({ zeitraum: period.key, von: period.von, bis: period.bis })}`;
  if (error || !s) return <p role="alert" className="notice notice--error">Der Bericht konnte nicht erstellt werden{error ? `: ${error}` : "."}</p>;
  const created = new Date(s.erstellt).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "long", timeStyle: "short" });

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>AK Technik Center</p>
          <h1 className="page-title">{reportTitle(s.von, s.bis)}</h1>
          <p className="muted" style={{ margin: "4px 0 0", fontSize: 14 }}>
            Zeitraum {dateLong(s.von)} bis {dateLong(s.bis)} · erstellt am {created} von {[user.profile.first_name, user.profile.last_name].filter(Boolean).join(" ") || "–"}
          </p>
        </div>
        <div className="no-print" style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Link className="btn" href={back}>Zurück</Link>
          <a className="btn" href={`/statistik/export?${new URLSearchParams({ zeitraum: period.key, von: period.von, bis: period.bis })}`}>Excel/CSV</a>
          <PrintButton label="Drucken / als PDF speichern" />
        </div>
      </header>

      <div className="stats-grid">
        <section className="card report-section" aria-labelledby="r-auftraege">
          <h2 id="r-auftraege" className="card__title">Aufträge und Veranstaltungen</h2>
          <Rows rows={[
            ["Aufträge im Zeitraum", s.auftraege.im_zeitraum], ["davon abgeschlossen", s.auftraege.abgeschlossen],
            ["davon abgebrochen", s.auftraege.abgebrochen], ["Termine im Zeitraum", s.termine.im_zeitraum],
            ["Eingetragene Stunden bei Aufträgen", Number(s.auftraege.stunden).toLocaleString("de-DE")],
            ["Ø Bearbeitungszeit", s.auftraege.bearbeitung_tage === null ? "–" : `${Number(s.auftraege.bearbeitung_tage).toLocaleString("de-DE")} Tage`],
            ["Zurzeit offen / überfällig", `${s.auftraege.offen} / ${s.auftraege.ueberfaellig}`],
          ]} />
          <h3 className="muted" style={{ fontSize: 14, margin: "14px 0 8px" }}>Nach Auftragsart</h3>
          <BarList label="Aufträge nach Art" items={s.auftraege.nach_art.map((r) => ({ label: r.name, value: r.n }))} />
          <h3 className="muted" style={{ fontSize: 14, margin: "14px 0 8px" }}>Nach Status</h3>
          <BarList label="Aufträge nach Status" items={Object.entries(s.auftraege.nach_status).map(([k, v]) => ({ label: statusLabel(k), value: v }))} />
        </section>

        <section className="card report-section" aria-labelledby="r-inventar">
          <h2 id="r-inventar" className="card__title">Inventar</h2>
          <Rows rows={[
            ["Geräte (Stück)", `${s.inventar.geraete} (${s.inventar.stueck})`], ["Aktueller Wert", formatEuro(s.inventar.wert)],
            ["Kaufwert", formatEuro(s.inventar.kaufwert)], ["Defekt / in Reparatur", s.inventar.defekt], ["Vermisst", s.inventar.vermisst],
            ["Ausleihen im Zeitraum", s.inventar.ausleihen_im_zeitraum], ["Reservierungen im Zeitraum", s.inventar.reservierungen_im_zeitraum],
            ["Reparaturen im Zeitraum", s.inventar.reparaturen_im_zeitraum],
          ]} />
          <h3 className="muted" style={{ fontSize: 14, margin: "14px 0 8px" }}>Wert nach Kategorie</h3>
          <BarList label="Wert nach Kategorie" items={s.inventar.nach_kategorie.map((r) => ({ label: r.name, value: Number(r.wert), display: formatEuro(Number(r.wert)) }))} />
          <h3 className="muted" style={{ fontSize: 14, margin: "14px 0 8px" }}>Nach Zustand</h3>
          <BarList label="Geräte nach Zustand" items={Object.entries(s.inventar.nach_zustand).map(([k, v]) => ({ label: conditionLabel(k), value: v }))} />
        </section>

        <section className="card report-section" aria-labelledby="r-team">
          <h2 id="r-team" className="card__title">Mitglieder und Aufgaben</h2>
          <Rows rows={[
            ["Aktive Mitglieder", s.mitglieder.aktiv], ["Eingetreten / ausgetreten", `${s.mitglieder.eingetreten} / ${s.mitglieder.ausgetreten}`],
            ["Ehemalige", s.mitglieder.ehemalig], ["Aufgaben erledigt", s.aufgaben.erledigt_im_zeitraum],
            ["Aufgaben neu", s.aufgaben.neu_im_zeitraum], ["Aufgaben offen / überfällig", `${s.aufgaben.offen} / ${s.aufgaben.ueberfaellig}`],
            ["Erfasste Stunden (Aufgaben)", hours(s.aufgaben.minuten)], ["Nachrichten", s.kommunikation.nachrichten],
            ["KI-Antworten", s.ki.anfragen_server + s.ki.anfragen_geraet],
          ]} />
        </section>

        <section className="card report-section" aria-labelledby="r-verlauf">
          <h2 id="r-verlauf" className="card__title">Aufträge pro Monat</h2>
          <Columns label="Aufträge" columns={s.verlauf.map((m) => ({ label: monthShort(m.monat), value: m.auftraege }))} />
        </section>
      </div>

      {s.personen && s.personen.length > 0 && (
        <section className="card report-section" aria-labelledby="r-personen">
          <h2 id="r-personen" className="card__title">Einsatz der Mitglieder</h2>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col" style={{ textAlign: "right" }}>Aufträge</th>
                  <th scope="col" style={{ textAlign: "right" }}>Stunden</th>
                  <th scope="col" style={{ textAlign: "right" }}>Aufgaben erledigt</th>
                </tr>
              </thead>
              <tbody>
                {s.personen.map((p) => (
                  <tr key={p.id}>
                    <td>{p.name || "–"}</td>
                    <td style={{ textAlign: "right" }}>{p.auftraege_geleitet + p.auftraege_dabei}</td>
                    <td style={{ textAlign: "right" }}>{(Number(p.stunden) + p.aufgaben_minuten / 60).toLocaleString("de-DE", { maximumFractionDigits: 1 })}</td>
                    <td style={{ textAlign: "right" }}>{p.aufgaben_erledigt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
