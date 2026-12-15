"use client";

import { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";
import { badgeCheckPath } from "@/lib/badge";
import { readableMask } from "@/lib/qr-mask";
import { issueBadgeToken, issueVisitorToken } from "./actions";

/**
 * Ausweis-QR-Code: holt alle 60 Sekunden eine neue Kennung (gültig 90 s).
 * Ein Screenshot ist dadurch nach kurzer Zeit wertlos.
 */
export function BadgeQr({ visitorLink }: { visitorLink?: string } = {}) {
  const [qr, setQr] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    const r = visitorLink ? await issueVisitorToken(visitorLink) : await issueBadgeToken();
    if ("error" in r) {
      setError(r.error);
      setQr(null);
      return;
    }
    setError("");
    const url = `${window.location.origin}${badgeCheckPath(r.token)}`;
    setQr(await QRCode.toDataURL(url, { margin: 4, width: 280, errorCorrectionLevel: "M", maskPattern: readableMask(url, "M"), color: { dark: "#0b1530", light: "#ffffff" } }));
    setExpiresAt(Date.parse(r.expiresAt));
  }, [visitorLink]);

  useEffect(() => {
    // Erste Kennung beim Öffnen, danach jede Minute neu.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
    const t = setInterval(() => void refresh(), 60_000);
    return () => clearInterval(t);
  }, [refresh]);

  useEffect(() => {
    const tick = () => setSeconds(expiresAt ? Math.max(0, Math.round((expiresAt - Date.now()) / 1000)) : 0);
    tick(); // sofort anzeigen, nicht erst nach der ersten Sekunde
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [expiresAt]);

  if (error) return <p role="alert" className="notice notice--error">{error}</p>;

  return (
    <div className="badge-qr">
      {qr ? (
        // eslint-disable-next-line @next/next/no-img-element -- lokal erzeugtes Data-URL-Bild
        <img src={qr} width={220} height={220} alt="QR-Code des Ausweises zur Prüfung" draggable={false} className="badge-qr__img" />
      ) : (
        <div className="skeleton" style={{ width: 220, height: 220 }} />
      )}
      <span className="badge-qr__hint" aria-live="polite">
        {qr ? `Code erneuert sich automatisch · noch ${seconds} s gültig` : "Code wird erzeugt …"}
      </span>
    </div>
  );
}
