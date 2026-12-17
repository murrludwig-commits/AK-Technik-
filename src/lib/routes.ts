/** Seiten, die ohne Anmeldung erreichbar sind. */
const PUBLIC_PREFIXES = ["/anmelden", "/einrichtung", "/einladung", "/aktivieren", "/auth/", "/b", "/wartung", "/abo", "/termine", "/fotos"];

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PREFIXES.some((p) => (p.endsWith("/") ? pathname.startsWith(p) : pathname === p || pathname.startsWith(p + "/")));
}
