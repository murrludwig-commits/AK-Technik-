/** Seiten, die ohne Anmeldung erreichbar sind. */
const PUBLIC_PREFIXES = ["/anmelden", "/einrichtung", "/einladung", "/auth/"];

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PREFIXES.some((p) => (p.endsWith("/") ? pathname.startsWith(p) : pathname === p || pathname.startsWith(p + "/")));
}
