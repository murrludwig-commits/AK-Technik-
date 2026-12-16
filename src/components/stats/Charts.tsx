/**
 * Einfache, barrierearme Diagramme ohne Bibliothek (Server-Komponenten).
 * Eine Datenreihe in Akzentfarbe, Werte stehen als Text daneben (Farbe trägt nie allein die Information),
 * Hover zeigt den genauen Wert, jede Grafik hat eine Tabellenansicht.
 */

export interface BarItem {
  label: string;
  value: number;
  /** Anzeige des Werts, z. B. „1.234,00 €“ (Standard: Zahl) */
  display?: string;
  href?: string;
}

const fmt = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 1 });

/** Waagrechte Balken, z. B. Geräte nach Kategorie. */
export function BarList({ items, label, empty = "Noch keine Daten im Zeitraum." }: { items: BarItem[]; label: string; empty?: string }) {
  const max = Math.max(0, ...items.map((i) => i.value));
  if (items.length === 0 || max === 0) return <p className="muted" style={{ margin: 0 }}>{empty}</p>;
  return (
    <ul className="barlist" aria-label={label}>
      {items.map((i) => {
        const text = i.display ?? fmt(i.value);
        const name = i.href ? <a href={i.href}>{i.label}</a> : i.label;
        return (
          <li key={i.label} className="barlist__row" title={`${i.label}: ${text}`}>
            <span className="barlist__label">{name}</span>
            <span className="barlist__track" aria-hidden="true">
              <span className="barlist__bar" style={{ width: `${Math.max(1.5, (i.value / max) * 100)}%` }} />
            </span>
            <span className="barlist__value">{text}</span>
          </li>
        );
      })}
    </ul>
  );
}

export interface Column {
  label: string;
  value: number;
  display?: string;
}

/** Senkrechte Säulen für den Verlauf über Monate (eine Kennzahl pro Grafik, keine zweite Achse). */
export function Columns({ columns, label, unit = "" }: { columns: Column[]; label: string; unit?: string }) {
  const max = Math.max(0, ...columns.map((c) => c.value));
  const peak = columns.reduce((a, c, i) => (c.value > columns[a].value ? i : a), 0);
  return (
    <figure className="columns" aria-label={label}>
      {max === 0 ? (
        <p className="muted" style={{ margin: 0 }}>Noch keine Daten im Zeitraum.</p>
      ) : (
        <div className="columns__plot">
          {columns.map((c, i) => {
            const text = (c.display ?? fmt(c.value)) + unit;
            return (
              <div key={c.label} className="columns__col" title={`${c.label}: ${text}`}>
                <span className={`columns__val${i === peak || i === columns.length - 1 ? "" : " columns__val--quiet"}`}>{c.value ? text : ""}</span>
                <span className="columns__bar" style={{ height: `${c.value ? Math.max(3, (c.value / max) * 100) : 0}%` }} />
                <span className="columns__label">{c.label}</span>
              </div>
            );
          })}
        </div>
      )}
      <details className="columns__table no-print">
        <summary>Als Tabelle anzeigen</summary>
        <table className="table">
          <thead><tr><th scope="col">Monat</th><th scope="col" style={{ textAlign: "right" }}>{label}</th></tr></thead>
          <tbody>
            {columns.map((c) => (
              <tr key={c.label}><td>{c.label}</td><td style={{ textAlign: "right" }}>{(c.display ?? fmt(c.value)) + unit}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
