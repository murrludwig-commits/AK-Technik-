"use client";

import { useEffect, useState } from "react";

const fmt = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Europe/Berlin" });

/**
 * Lebendes Siegel: laufende Uhrzeit + bewegter Schimmer. Ein Screenshot oder Foto des Bildschirms
 * zeigt eine stehende Uhr – beim Vorzeigen sieht die prüfende Person sofort, ob der Ausweis „lebt“.
 */
export function LiveSeal() {
  const [now, setNow] = useState<string | null>(null);
  useEffect(() => {
    const tick = () => setNow(fmt.format(new Date()));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <span className="live-seal" aria-label={now ? `Live-Ausweis, Uhrzeit ${now}` : "Live-Ausweis"}>
      <span className="live-seal__dot" aria-hidden="true" />
      <span>LIVE {now ?? "--:--:--"}</span>
    </span>
  );
}
