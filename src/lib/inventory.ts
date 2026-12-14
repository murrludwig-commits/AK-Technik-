/** Gerätezustände laut Konzept §7.3 – Schlüssel wie in der Datenbank. */
export const CONDITIONS = [
  { key: "neu", label: "Neu", tone: "info" },
  { key: "hervorragend", label: "Hervorragend", tone: "ok" },
  { key: "gut", label: "Gut", tone: "ok" },
  { key: "gebraucht", label: "Gebraucht", tone: "neutral" },
  { key: "beschaedigt", label: "Beschädigt", tone: "warn" },
  { key: "defekt", label: "Defekt", tone: "warn" },
  { key: "in_reparatur", label: "In Reparatur", tone: "warn" },
  { key: "ausgemustert", label: "Ausgemustert", tone: "neutral" },
  { key: "vermisst", label: "Vermisst", tone: "error" },
] as const;

export type ConditionKey = (typeof CONDITIONS)[number]["key"];

export function conditionLabel(key: string): string {
  return CONDITIONS.find((c) => c.key === key)?.label ?? key;
}

export function conditionTone(key: string): string {
  return CONDITIONS.find((c) => c.key === key)?.tone ?? "neutral";
}

export function isCondition(value: string): value is ConditionKey {
  return CONDITIONS.some((c) => c.key === value);
}

/** Geräte in diesen Zuständen können nicht ausgeliehen werden (wie in der Datenbank). */
export const NOT_LOANABLE: readonly string[] = ["defekt", "in_reparatur", "vermisst", "ausgemustert"];

export const LOCATION_KINDS = [
  { key: "lager", label: "Lager" },
  { key: "regal", label: "Regal" },
  { key: "fach", label: "Fach" },
  { key: "sonstiges", label: "Sonstiges" },
] as const;

/** Pfad, unter dem ein QR-Code/NFC-Tag ein Gerät öffnet. */
export function tagPath(tagCode: string): string {
  return `/inventar/t/${tagCode}`;
}

/**
 * Liest aus einem gescannten Text die Gerätekennung:
 * - Link auf /inventar/t/<code> (eigener QR-Code oder NFC-Tag)
 * - sonst der Text selbst (z. B. Inventarnummer als Barcode)
 */
export function codeFromScan(text: string): string | null {
  const t = text.trim();
  if (!t) return null;
  const m = t.match(/\/inventar\/t\/([A-Za-z0-9-]{1,64})(?:[/?#]|$)/);
  if (m) return m[1];
  if (/^[A-Za-z0-9-]{1,64}$/.test(t)) return t;
  return null;
}

const euro = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
export function formatEuro(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "–";
  const n = typeof value === "string" ? Number(value) : value;
  return Number.isFinite(n) ? euro.format(n) : "–";
}

/** Eine Zeile CSV (Semikolon, für deutsches Excel), mit korrekter Maskierung. */
export function csvRow(values: (string | number | null | undefined)[]): string {
  return values
    .map((v) => {
      const s = v === null || v === undefined ? "" : String(v);
      // Formel-Injektion verhindern (Excel führt =,+,-,@ am Anfang aus)
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return /[;"\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    })
    .join(";");
}
