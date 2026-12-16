import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { BarList, Columns } from "@/components/stats/Charts";
import { can, requireUser } from "@/lib/auth";
import { conditionLabel, formatEuro } from "@/lib/inventory";
import { statusLabel } from "@/lib/orders";
import { PERIODS, hours, monthShort, reportTitle } from "@/lib/stats";
import { loadStats } from "@/lib/stats-data";
import { taskStatusLabel } from "@/lib/tasks";

export const metadata: Metadata = { title: "Statistiken" };

type Search = Promise<{ zeitraum?: string; von?: string; bis?: string }>;

export default function StatsPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Stats searchParams={searchParams} />
    </Suspense>
  );
}

function Kpi({ label, value, tone, href }: { label: string; value: string | number; tone?: "warn" | "error"; href?: string }) {
  const cls = `kpi${tone ? ` kpi--${tone}` : ""}`;
  const inner = (
    <>
      <span className="kpi__label">{label}</span>
      <span className="kpi__value">{typeof value === "number" ? value.toLocaleString("de-DE") : value}</span>
    </>
  );
  return href ? <Link className={cls} href={href}>{inner}</Link> : <div className={cls}>{inner}</div>;
}

function entries(rec: Record<string, number>, label: (k: string) => string) {
  return Object.entries(rec).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: label(k), value: v }));
}

async function Stats({ searchParams }: { searchParams: Search }) {
  const user = await requireUser();
  if (!can(user, "stats.view")) return <NoAccess permission="stats.view" />;
  const sp = await searchParams;
  const { period, stats: s, error } = await loadStats(sp.zeitraum, sp.von, sp.bis);
  const query = new URLSearchParams({ zeitraum: period.key, von: period.von, bis: period.bis }).toString();

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>Auswertungen</p>
          <h1 className="page-title">Statistiken</h1>
        </div>
        <div className="no-print" style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Link className="btn" href={`/statistik/bericht?${query}`}>Bericht (Drucken / PDF)</Link>
          <a className="btn" href={`/statistik/export?${query}`}>Export (Excel/CSV)</a>
        </div>
      </header>

      <form className="toolbar no-print" aria-label="Zeitraum wählen">
        <div className="field" style={{ flex: "1 1 180px" }}>
          <label htmlFor="zeitraum">Zeitraum</label>
          <select id="zeitraum" name="zeitraum" defaultValue={period.key}>
            {PERIODS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
        </div>
        <div className="field" style={{ flex: "1 1 140px" }}>
          <label htmlFor="von">Von (bei „Eigener Zeitraum“)</label>
          <input id="von" name="von" type="date" defaultValue={period.von} />
        </div>
        <div className="field" style={{ flex: "1 1 140px" }}>
          <label htmlFor="bis">Bis</label>
          <input id="bis" name="bis" type="date" defaultValue={period.bis} />
        </div>
        <button type="submit" className="btn btn--primary">Anzeigen</button>
      </form>

      {error || !s ? (
        <p role="alert" className="notice notice--error">Die Statistik konnte nicht geladen werden{error ? `: ${error}` : "."}</p>
      ) : (
        <>
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            {reportTitle(s.von, s.bis)} · alle Zahlen live aus der Datenbank. „Jetzt“-Werte (z. B. offene Aufträge) gelten unabhängig vom Zeitraum.
          </p>

          <section className="kpis" aria-label="Wichtigste Kennzahlen">
            <Kpi label="Aktive Mitglieder" value={s.mitglieder.aktiv} />
            <Kpi label="Aufträge im Zeitraum" value={s.auftraege.im_zeitraum} href="/auftraege" />
            <Kpi label="Termine im Zeitraum" value={s.termine.im_zeitraum} href="/kalender" />
            <Kpi label="Inventarwert" value={formatEuro(s.inventar.wert)} />
            <Kpi label="Defekt / Reparatur" value={s.inventar.defekt} tone={s.inventar.defekt ? "warn" : undefined} href="/inventar?ansicht=defekt" />
            <Kpi label="Aufgaben überfällig" value={s.aufgaben.ueberfaellig} tone={s.aufgaben.ueberfaellig ? "error" : undefined} href="/aufgaben" />
          </section>

          <section className="card" aria-labelledby="h-ich">
            <h2 id="h-ich" className="card__title">Meine Aktivität im Zeitraum</h2>
            <div className="kpis">
              <Kpi label="Aufträge geleitet" value={s.ich.auftraege_geleitet} />
              <Kpi label="Aufträge dabei" value={s.ich.auftraege_dabei} />
              <Kpi label="Stunden bei Aufträgen" value={Number(s.ich.stunden).toLocaleString("de-DE")} />
              <Kpi label="Aufgaben erledigt" value={s.ich.aufgaben_erledigt} />
              <Kpi label="Aufgaben offen" value={s.ich.aufgaben_offen} />
              <Kpi label="Termine zugesagt" value={s.ich.termine_zugesagt} />
            </div>
          </section>

          <section className="card" aria-labelledby="h-verlauf">
            <h2 id="h-verlauf" className="card__title">Verlauf pro Monat</h2>
            <div className="stats-grid">
              <div>
                <h3 className="muted" style={{ fontSize: 14, margin: "0 0 8px" }}>Aufträge (nach Veranstaltungsbeginn)</h3>
                <Columns label="Aufträge" columns={s.verlauf.map((m) => ({ label: monthShort(m.monat), value: m.auftraege }))} />
              </div>
              <div>
                <h3 className="muted" style={{ fontSize: 14, margin: "0 0 8px" }}>Erledigte Aufgaben</h3>
                <Columns label="Erledigte Aufgaben" columns={s.verlauf.map((m) => ({ label: monthShort(m.monat), value: m.aufgaben_erledigt }))} />
              </div>
              <div>
                <h3 className="muted" style={{ fontSize: 14, margin: "0 0 8px" }}>Neue Mitglieder</h3>
                <Columns label="Neue Mitglieder" columns={s.verlauf.map((m) => ({ label: monthShort(m.monat), value: m.neue_mitglieder }))} />
              </div>
              <div>
                <h3 className="muted" style={{ fontSize: 14, margin: "0 0 8px" }}>Anschaffungen (Kaufpreis)</h3>
                <Columns label="Anschaffungen" columns={s.verlauf.map((m) => ({ label: monthShort(m.monat), value: Number(m.anschaffungen_eur), display: formatEuro(Number(m.anschaffungen_eur)) }))} />
              </div>
            </div>
          </section>

          <div className="stats-grid">
            <section className="card" aria-labelledby="h-auftraege">
              <h2 id="h-auftraege" className="card__title">Aufträge</h2>
              <div className="kpis">
                <Kpi label="Abgeschlossen" value={s.auftraege.abgeschlossen} />
                <Kpi label="Abgebrochen" value={s.auftraege.abgebrochen} />
                <Kpi label="Jetzt offen" value={s.auftraege.offen} />
                <Kpi label="Jetzt überfällig" value={s.auftraege.ueberfaellig} tone={s.auftraege.ueberfaellig ? "warn" : undefined} />
                <Kpi label="Ø Bearbeitung" value={s.auftraege.bearbeitung_tage === null ? "–" : `${Number(s.auftraege.bearbeitung_tage).toLocaleString("de-DE")} Tage`} />
                <Kpi label="Eingetragene Stunden" value={Number(s.auftraege.stunden).toLocaleString("de-DE")} />
              </div>
              <h3 className="muted" style={{ fontSize: 14, margin: "16px 0 8px" }}>Nach Auftragsart</h3>
              <BarList label="Aufträge nach Art" items={s.auftraege.nach_art.map((r) => ({ label: r.name, value: r.n }))} />
              <h3 className="muted" style={{ fontSize: 14, margin: "16px 0 8px" }}>Nach Status</h3>
              <BarList label="Aufträge nach Status" items={entries(s.auftraege.nach_status, statusLabel)} />
            </section>

            <section className="card" aria-labelledby="h-inventar">
              <h2 id="h-inventar" className="card__title">Inventar</h2>
              <div className="kpis">
                <Kpi label="Geräte (Stück)" value={`${s.inventar.geraete.toLocaleString("de-DE")} (${s.inventar.stueck.toLocaleString("de-DE")})`} />
                <Kpi label="Kaufwert" value={formatEuro(s.inventar.kaufwert)} />
                <Kpi label="Vermisst" value={s.inventar.vermisst} tone={s.inventar.vermisst ? "error" : undefined} href="/inventar?ansicht=vermisst" />
                <Kpi label="Ausleihen" value={s.inventar.ausleihen_im_zeitraum} />
                <Kpi label="Reservierungen" value={s.inventar.reservierungen_im_zeitraum} />
                <Kpi label="Reparaturen" value={s.inventar.reparaturen_im_zeitraum} />
              </div>
              <h3 className="muted" style={{ fontSize: 14, margin: "16px 0 8px" }}>Geräte nach Kategorie</h3>
              <BarList label="Geräte nach Kategorie" items={s.inventar.nach_kategorie.map((r) => ({ label: r.name, value: r.n }))} />
              <h3 className="muted" style={{ fontSize: 14, margin: "16px 0 8px" }}>Wert nach Kategorie</h3>
              <BarList label="Wert nach Kategorie" items={s.inventar.nach_kategorie.map((r) => ({ label: r.name, value: Number(r.wert), display: formatEuro(Number(r.wert)) }))} />
              <h3 className="muted" style={{ fontSize: 14, margin: "16px 0 8px" }}>Nach Zustand</h3>
              <BarList label="Geräte nach Zustand" items={entries(s.inventar.nach_zustand, conditionLabel)} />
              <h3 className="muted" style={{ fontSize: 14, margin: "16px 0 8px" }}>Am häufigsten ausgeliehen</h3>
              <BarList label="Meist ausgeliehene Geräte" items={s.inventar.meist_ausgeliehen.map((r) => ({ label: `${r.name} (${r.nummer})`, value: r.n }))} empty="Keine Ausleihen im Zeitraum." />
              <h3 className="muted" style={{ fontSize: 14, margin: "16px 0 8px" }}>Am häufigsten reserviert (Auslastung)</h3>
              <BarList label="Meist reservierte Geräte" items={s.inventar.meist_reserviert.map((r) => ({ label: `${r.name} (${r.nummer})`, value: r.n }))} empty="Keine Reservierungen im Zeitraum." />
            </section>

            <section className="card" aria-labelledby="h-mitglieder">
              <h2 id="h-mitglieder" className="card__title">Mitglieder</h2>
              <div className="kpis">
                <Kpi label="Ehemalige" value={s.mitglieder.ehemalig} />
                <Kpi label="Eingetreten" value={s.mitglieder.eingetreten} />
                <Kpi label="Ausgetreten" value={s.mitglieder.ausgetreten} />
                <Kpi label="Warten auf Freigabe" value={s.mitglieder.wartend} />
              </div>
              <h3 className="muted" style={{ fontSize: 14, margin: "16px 0 8px" }}>Nach Rolle</h3>
              <BarList label="Mitglieder nach Rolle" items={s.mitglieder.nach_rolle.map((r) => ({ label: r.name, value: r.n }))} />
              <h3 className="muted" style={{ fontSize: 14, margin: "16px 0 8px" }}>Nach Klassenstufe</h3>
              <BarList label="Mitglieder nach Klassenstufe" items={s.mitglieder.nach_klasse.map((r) => ({ label: /^\d+$/.test(r.name) ? `Klasse ${r.name}` : r.name, value: r.n }))} />
            </section>

            <section className="card" aria-labelledby="h-aufgaben">
              <h2 id="h-aufgaben" className="card__title">Aufgaben, Termine, Kommunikation</h2>
              <div className="kpis">
                <Kpi label="Aufgaben offen" value={s.aufgaben.offen} />
                <Kpi label="Erledigt im Zeitraum" value={s.aufgaben.erledigt_im_zeitraum} />
                <Kpi label="Neu im Zeitraum" value={s.aufgaben.neu_im_zeitraum} />
                <Kpi label="Erfasste Stunden" value={hours(s.aufgaben.minuten)} />
                <Kpi label="Termine abgesagt" value={s.termine.abgesagt} />
                <Kpi label="Nachrichten" value={s.kommunikation.nachrichten} />
                <Kpi label="Aktive Chats" value={s.kommunikation.chats_aktiv} />
                <Kpi label="KI-Antworten" value={s.ki.anfragen_server + s.ki.anfragen_geraet} />
              </div>
              <h3 className="muted" style={{ fontSize: 14, margin: "16px 0 8px" }}>Aufgaben nach Status (jetzt)</h3>
              <BarList label="Aufgaben nach Status" items={entries(s.aufgaben.nach_status, taskStatusLabel)} />
              <h3 className="muted" style={{ fontSize: 14, margin: "16px 0 8px" }}>Termine nach Kalender</h3>
              <BarList label="Termine nach Kalender" items={s.termine.nach_kalender.map((r) => ({ label: r.name, value: r.n }))} />
            </section>
          </div>

          {s.personen && (
            <section className="card" aria-labelledby="h-personen">
              <h2 id="h-personen" className="card__title">Mitglieder im Einzelnen</h2>
              <p className="muted" style={{ margin: "0 0 10px", fontSize: 13 }}>Nur sichtbar mit dem Recht „Personen-Statistiken ansehen“ (Owner und Admins).</p>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">Name</th>
                      <th scope="col" style={{ textAlign: "right" }}>Aufträge geleitet</th>
                      <th scope="col" style={{ textAlign: "right" }}>Aufträge dabei</th>
                      <th scope="col" style={{ textAlign: "right" }}>Stunden</th>
                      <th scope="col" style={{ textAlign: "right" }}>Aufgaben erledigt</th>
                      <th scope="col" style={{ textAlign: "right" }}>Aufgaben offen</th>
                      <th scope="col" style={{ textAlign: "right" }}>Termine zugesagt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.personen.length === 0 && <tr><td colSpan={7} className="muted">Noch keine aktiven Mitglieder.</td></tr>}
                    {s.personen.map((p) => (
                      <tr key={p.id}>
                        <td>{p.name || "–"} {p.nummer && <span className="muted">({p.nummer})</span>}</td>
                        <td style={{ textAlign: "right" }}>{p.auftraege_geleitet}</td>
                        <td style={{ textAlign: "right" }}>{p.auftraege_dabei}</td>
                        <td style={{ textAlign: "right" }}>{(Number(p.stunden) + p.aufgaben_minuten / 60).toLocaleString("de-DE", { maximumFractionDigits: 1 })}</td>
                        <td style={{ textAlign: "right" }}>{p.aufgaben_erledigt}</td>
                        <td style={{ textAlign: "right" }}>{p.aufgaben_offen}</td>
                        <td style={{ textAlign: "right" }}>{p.termine_zugesagt}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </>
  );
}
