/** Pfad, unter dem ein Ausweis-QR-Code geprüft wird. */
export function badgeCheckPath(token: string): string {
  return `/ausweis/pruefen/${token}`;
}

/** Liest die Ausweis-Kennung aus einem gescannten Text (Link oder reine Kennung). */
export function badgeTokenFromScan(text: string): string | null {
  const t = text.trim();
  const m = t.match(/\/ausweis\/pruefen\/([0-9a-f]{32})(?:[/?#]|$)/);
  if (m) return m[1];
  return /^[0-9a-f]{32}$/.test(t) ? t : null;
}

/** Gültig bis: Owner dauerhaft; sonst 31. Juli des Abschlussjahres bzw. Verlängerung (wie in der Datenbank). */
export function badgeValidUntil(p: { is_owner: boolean; graduation_year: number | null; membership_extended_until: string | null }): string | null {
  if (p.is_owner) return null;
  const grad = p.graduation_year ? `${p.graduation_year}-07-31` : null;
  const ext = p.membership_extended_until;
  if (grad && ext) return grad > ext ? grad : ext;
  return grad ?? ext ?? null;
}
