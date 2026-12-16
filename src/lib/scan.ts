import { badgeCheckPath, badgeTokenFromScan } from "./badge";
import { codeFromScan } from "./inventory";

/** Was ein gescannter Code im AK Technik Center ist. */
export type ScanTarget =
  | { kind: "ausweis"; path: string }
  | { kind: "besucher"; path: string }
  | { kind: "geraet"; code: string }
  | { kind: "app"; path: string }
  | { kind: "fremd"; text: string };

/** Bereiche der App, die ein Link im QR-Code öffnen darf (keine fremden Seiten). */
const APP_PATHS = /^\/(?:inventar|ausweis|auftraege|kalender|aufgaben|dateien|vorlagen|chat|erinnerungen|benachrichtigungen|einladung|b)(?:[/?#]|$)/;

/** Liest den Pfad aus einem Link, wenn er zu dieser App gehört (gleiche Adresse oder nur ein Pfad). */
function appPath(text: string, origin: string | null): string | null {
  if (text.startsWith("/")) return APP_PATHS.test(text) ? text : null;
  try {
    const url = new URL(text);
    if (origin && url.origin !== origin) return null;
    const path = url.pathname + url.search + url.hash;
    return APP_PATHS.test(path) ? path : null;
  } catch {
    return null;
  }
}

/**
 * Ordnet einen gescannten Text (QR-Code, Barcode, NFC-Tag oder Eingabe) zu:
 * Ausweis (App, gedruckte Karte), Besucherausweis, Gerät oder anderer App-Link.
 * `origin` ist die Adresse der App (z. B. https://ak-technik.vercel.app); Links auf fremde Seiten werden nie geöffnet.
 */
export function classifyScan(raw: string, origin: string | null = null): ScanTarget | null {
  const text = raw.trim();
  if (!text) return null;

  const badge = badgeTokenFromScan(text);
  if (badge) return { kind: "ausweis", path: badgeCheckPath(badge) };

  const isLink = /^https?:\/\//i.test(text) || text.startsWith("/");
  if (isLink) {
    const path = appPath(text, origin);
    if (!path) return { kind: "fremd", text };
    const visitor = /^\/b\/([0-9a-f]{24,64})(?:[/?#]|$)/.exec(path);
    if (visitor) return { kind: "besucher", path: `/b/${visitor[1]}` };
    const item = codeFromScan(path);
    if (path.startsWith("/inventar/t/") && item) return { kind: "geraet", code: item };
    return { kind: "app", path };
  }

  const item = codeFromScan(text);
  return item ? { kind: "geraet", code: item } : { kind: "fremd", text };
}
