/** Pfad, unter dem ein Ausweis-QR-Code geprüft wird. */
export function badgeCheckPath(token: string): string {
  return `/ausweis/pruefen/${token}`;
}

/** Gültige Code-Formen: 32 Hex (App/Besucher-Link, kurzlebig) oder „p“ + 40 Hex (gedruckte Karte, fest). */
export const BADGE_CODE = /^(?:[0-9a-f]{32}|p[0-9a-f]{40})$/;

/** Liest die Ausweis-Kennung aus einem gescannten Text (Link oder reine Kennung). */
export function badgeTokenFromScan(text: string): string | null {
  const t = text.trim();
  const m = t.match(/\/ausweis\/pruefen\/([0-9a-f]{32}|p[0-9a-f]{40})(?:[/?#]|$)/);
  if (m) return m[1];
  return BADGE_CODE.test(t) ? t : null;
}

/** Prüf-Link einer gedruckten Karte (fester Karten-Code). */
export function printCheckPath(printCode: string): string {
  return badgeCheckPath(`p${printCode}`);
}

/** Öffentlicher Link eines Besucherausweises (ohne Anmeldung). */
export function visitorPath(linkCode: string): string {
  return `/b/${linkCode}`;
}

/** Manuelle Eingabe: Kartennummer (K-00012) oder Mitgliedsnummer (AKT-0012), tolerant geschrieben. */
export function normalizeBadgeNumber(input: string): string | null {
  const t = input.trim().toUpperCase().replace(/\s+/g, "");
  let m = /^K-?(\d{1,6})$/.exec(t);
  if (m) return `K-${m[1].padStart(5, "0")}`;
  m = /^AKT-?(\d{1,6})$/.exec(t);
  if (m) return `AKT-${m[1].padStart(4, "0")}`;
  return null;
}

export const ROLE_COLOR_KEYS = ["owner", "admin", "mitarbeiter", "mitglied", "ehemalig", "besucher"] as const;
export type RoleColorKey = (typeof ROLE_COLOR_KEYS)[number];
export const ROLE_COLOR_LABEL: Record<RoleColorKey, string> = {
  owner: "Owner", admin: "Administrator", mitarbeiter: "Mitarbeiter", mitglied: "Mitglied", ehemalig: "Ehemalige", besucher: "Besucher",
};
export const DEFAULT_COLORS: Record<RoleColorKey, string> = {
  owner: "#f5b301", admin: "#22d3ee", mitarbeiter: "#38bdf8", mitglied: "#22d3ee", ehemalig: "#94a3b8", besucher: "#a78bfa",
};

/** Farbe für eine Rolle; eigene Rollen nutzen die Mitglieder-Farbe. */
export function roleColor(colors: Partial<Record<string, string>> | null | undefined, isOwner: boolean, roleKey: string | null | undefined): string {
  const key = isOwner ? "owner" : roleKey && (ROLE_COLOR_KEYS as readonly string[]).includes(roleKey) ? roleKey : "mitglied";
  const c = colors?.[key];
  return c && /^#[0-9a-f]{6}$/i.test(c) ? c : DEFAULT_COLORS[key as RoleColorKey];
}

/** Lesbare Textfarbe (dunkel/hell) auf einer Hintergrundfarbe. */
export function textOn(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.35 ? "#0b1530" : "#ffffff";
}

export const CARD_STATUS: Record<string, { label: string; tone: string }> = {
  aktiv: { label: "Aktiv", tone: "ok" },
  gesperrt: { label: "Gesperrt", tone: "error" },
  verloren: { label: "Verloren gemeldet", tone: "error" },
  ersetzt: { label: "Ersetzt", tone: "neutral" },
};

export const SCAN_METHOD: Record<string, string> = {
  app: "App-Code", link: "Besucher-Link", karte: "Gedruckte Karte", manuell: "Manuelle Eingabe",
};

/** Gültig bis: Owner dauerhaft; sonst 31. Juli des Abschlussjahres bzw. Verlängerung (wie in der Datenbank). */
export function badgeValidUntil(p: { is_owner: boolean; graduation_year: number | null; membership_extended_until: string | null }): string | null {
  if (p.is_owner) return null;
  const grad = p.graduation_year ? `${p.graduation_year}-07-31` : null;
  const ext = p.membership_extended_until;
  if (grad && ext) return grad > ext ? grad : ext;
  return grad ?? ext ?? null;
}
