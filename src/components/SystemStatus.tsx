import { createClient } from "@/lib/supabase/server";

interface Status {
  zeit: string;
  schema: string;
  db_bytes: number;
  speicher: { bucket: string; dateien: number; bytes: number }[];
  speicher_limit_mb: number | null;
  konten: Record<string, number> | null;
  sitzungen_aktiv: number;
  nutzer_aktiv_24h: number;
  anmeldungen_24h: number;
  fehler_24h: number;
  fehler: { zeit: string; quelle: string; text: string }[];
  zeitplaene: { name: string; plan: string; aktiv: boolean; letzter: { status: string; start: string; meldung: string } | null; fehler_24h: number }[];
  ki_heute: number;
  push_geraete: number;
  push_offen: number;
  offen: { freigaben: number; loeschantraege: number; ueberfaellige_ausleihen: number };
  letzte_bereinigung: string | null;
}

const JOB: Record<string, string> = {
  "ak-erinnerungen": "Erinnerungen verschicken",
  "ak-push": "Push-Meldungen verschicken",
  "ak-datenschutz": "Datenschutz-Bereinigung",
  "ak-mitgliedschaft-austritt": "Austritte zum Schuljahresende",
  "ak-backup": "Nächtliche Sicherung",
};
const BUCKET: Record<string, string> = {
  files: "Dateien", "chat-files": "Chat-Anhänge", avatars: "Profilfotos", "inventory-photos": "Gerätefotos",
  knowledge: "Wissensablage", branding: "Logo", backups: "Sicherungen",
};

const mb = (b: number) => (b / 1048576).toLocaleString("de-DE", { maximumFractionDigits: 1 }) + " MB";
const dtFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" });

/** Echter Systemzustand aus der Datenbank (Speicher, Sitzungen, Zeitpläne, Fehler). */
export async function SystemStatus() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("system_status");
  const s = data as Status | null;
  if (error || !s) return <p role="alert" className="notice notice--error">Systemstatus nicht verfügbar{error ? `: ${error.message}` : ""}.</p>;
  const storageBytes = s.speicher.reduce((a, b) => a + Number(b.bytes), 0);
  const limit = s.speicher_limit_mb ? s.speicher_limit_mb * 1048576 : null;
  const pct = limit ? Math.round((storageBytes / limit) * 100) : null;
  const badJobs = s.zeitplaene.filter((j) => !j.aktiv || j.fehler_24h > 0 || j.letzter?.status === "failed");

  return (
    <>
      <section className="kpis" aria-label="Systemkennzahlen">
        <div className="kpi"><span className="kpi__label">Aktive Personen (24 h)</span><span className="kpi__value">{s.nutzer_aktiv_24h}</span></div>
        <div className="kpi"><span className="kpi__label">Anmeldungen (24 h)</span><span className="kpi__value">{s.anmeldungen_24h}</span></div>
        <div className={`kpi${pct !== null && pct >= 80 ? " kpi--warn" : ""}`}><span className="kpi__label">Dateispeicher{limit ? ` von ${mb(limit)}` : ""}</span><span className="kpi__value">{mb(storageBytes)}{pct !== null ? ` · ${pct} %` : ""}</span></div>
        <div className="kpi"><span className="kpi__label">Datenbank</span><span className="kpi__value">{mb(s.db_bytes)}</span></div>
        <div className={`kpi${s.fehler_24h ? " kpi--error" : ""}`}><span className="kpi__label">Fehler (24 h)</span><span className="kpi__value">{s.fehler_24h}</span></div>
        <div className={`kpi${badJobs.length ? " kpi--error" : ""}`}><span className="kpi__label">Zeitpläne mit Problemen</span><span className="kpi__value">{badJobs.length}</span></div>
      </section>
      <div className="grid">
        <section className="card" aria-labelledby="h-jobs">
          <h2 id="h-jobs" className="card__title">Automatische Abläufe</h2>
          <ul className="list">
            {s.zeitplaene.map((j) => (
              <li key={j.name} className="list__row" style={{ flexDirection: "column", alignItems: "flex-start", gap: 2 }}>
                <span>
                  {JOB[j.name] ?? j.name}{" "}
                  {!j.aktiv ? <span className="chip chip--error">aus</span>
                    : j.letzter?.status === "failed" || j.fehler_24h > 0 ? <span className="chip chip--error">Fehler</span>
                    : j.letzter ? <span className="chip chip--ok">läuft</span> : <span className="chip chip--neutral">noch nicht gelaufen</span>}
                </span>
                <span className="muted" style={{ fontSize: 12 }}>
                  Plan „{j.plan}“{j.letzter ? ` · zuletzt ${dtFmt.format(new Date(j.letzter.start))}` : ""}{j.fehler_24h ? ` · ${j.fehler_24h} Fehler in 24 h` : ""}
                  {j.letzter?.status === "failed" && j.letzter.meldung ? ` · ${j.letzter.meldung}` : ""}
                </span>
              </li>
            ))}
          </ul>
          <p className="muted" style={{ margin: 0, fontSize: 12 }}>Letzte Datenschutz-Bereinigung: {s.letzte_bereinigung ? dtFmt.format(new Date(s.letzte_bereinigung)) : "noch keine"}</p>
        </section>
        <section className="card" aria-labelledby="h-offen">
          <h2 id="h-offen" className="card__title">Offen und Nutzung</h2>
          <dl className="dl">
            <div><dt>Konten warten auf Freigabe</dt><dd>{s.offen.freigaben}</dd></div>
            <div><dt>Offene Löschanträge</dt><dd>{s.offen.loeschantraege}</dd></div>
            <div><dt>Überfällige Ausleihen</dt><dd>{s.offen.ueberfaellige_ausleihen}</dd></div>
            <div><dt>Konten</dt><dd>{s.konten ? Object.entries(s.konten).map(([k, v]) => `${({ active: "aktiv", pending: "wartend", blocked: "gesperrt", alumni: "ehemalig" } as Record<string, string>)[k] ?? k}: ${v}`).join(", ") : "–"}</dd></div>
            <div><dt>Angemeldete Geräte (24 h)</dt><dd>{s.sitzungen_aktiv}</dd></div>
            <div><dt>KI-Antworten heute</dt><dd>{s.ki_heute}</dd></div>
            <div><dt>Push-Geräte / wartende Meldungen</dt><dd>{s.push_geraete} / {s.push_offen}</dd></div>
            <div><dt>Datenbank-Stand</dt><dd>{s.schema}</dd></div>
          </dl>
        </section>
        <section className="card" aria-labelledby="h-speicher">
          <h2 id="h-speicher" className="card__title">Speicher nach Bereich</h2>
          {s.speicher.length === 0 ? <p className="muted" style={{ margin: 0 }}>Noch keine Dateien.</p> : (
            <ul className="list">
              {s.speicher.map((b) => <li key={b.bucket} className="list__row"><span>{BUCKET[b.bucket] ?? b.bucket}</span><span className="muted">{b.dateien} Dateien · {mb(Number(b.bytes))}</span></li>)}
            </ul>
          )}
        </section>
        {s.fehler.length > 0 && (
          <section className="card" aria-labelledby="h-fehler">
            <h2 id="h-fehler" className="card__title">Letzte Fehler</h2>
            <ul className="list">
              {s.fehler.map((f, i) => <li key={i} className="list__row" style={{ flexDirection: "column", alignItems: "flex-start" }}><span className="muted" style={{ fontSize: 12 }}>{dtFmt.format(new Date(f.zeit))} · {f.quelle}</span><span>{f.text}</span></li>)}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
