import { ViewTransition } from "react";

/**
 * Seitenwechsel-Animation. Ein Template wird bei jedem Wechsel des Hauptbereichs neu
 * eingehängt, dadurch greifen Ein- und Ausblenden:
 * - Wechsel über die untere Leiste: Seite gleitet in Richtung des neuen Symbols
 *   (Übergangstypen „tab-vor“ / „tab-zurueck“ setzt die Leiste).
 * - Alle anderen Wechsel: altes Bild blendet kurz aus, neue Seite steigt weich ein.
 * Browser ohne View-Transitions wechseln einfach ohne Animation.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <ViewTransition
      enter={{ "tab-vor": "tab-vor", "tab-zurueck": "tab-zurueck", default: "seite" }}
      exit={{ "tab-vor": "tab-vor", "tab-zurueck": "tab-zurueck", default: "seite" }}
      default="none"
    >
      {children}
    </ViewTransition>
  );
}
