"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { IScannerControls } from "@zxing/browser";
import { conditionLabel } from "@/lib/inventory";
import { classifyScan } from "@/lib/scan";
import { lookupCode, type ScanHit } from "../actions";

/**
 * Kamera-Scanner für QR-Codes und Barcodes (ZXing, funktioniert auf iPhone,
 * iPad, Android und PC-Webcams) sowie NFC-Lesen, wo der Browser es kann.
 * Erkennt auch Ausweise, Besucherausweise und andere Links der App und öffnet sie passend.
 */
export function Scanner({ canCheckBadges = false }: { canCheckBadges?: boolean }) {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const lastRef = useRef<{ code: string; at: number } | null>(null);
  const [running, setRunning] = useState(false);
  const [multi, setMulti] = useState(false);
  const [hits, setHits] = useState<ScanHit[]>([]);
  const [status, setStatus] = useState("");
  const [manual, setManual] = useState("");
  const [nfc, setNfc] = useState(false);
  const multiRef = useRef(multi);
  useEffect(() => {
    multiRef.current = multi;
  }, [multi]);

  useEffect(() => {
    // Erst im Browser bekannt.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNfc("NDEFReader" in window);
    return () => controlsRef.current?.stop();
  }, []);

  async function handle(text: string) {
    const target = classifyScan(text, window.location.origin);
    if (!target || target.kind === "fremd") {
      setStatus("Dieser Code gehört nicht zum AK Technik Center.");
      return;
    }
    if (target.kind === "ausweis") {
      if (!canCheckBadges) {
        setStatus("Das ist ein Ausweis. Ausweise prüfen dürfen nur Owner und Admins.");
        return;
      }
      controlsRef.current?.stop();
      setRunning(false);
      router.push(target.path);
      return;
    }
    if (target.kind === "besucher" || target.kind === "app") {
      controlsRef.current?.stop();
      setRunning(false);
      router.push(target.path);
      return;
    }
    const code = target.code;
    const now = Date.now();
    if (lastRef.current && lastRef.current.code === code && now - lastRef.current.at < 2500) return; // doppelte Erkennung
    lastRef.current = { code, at: now };

    if (!multiRef.current) {
      controlsRef.current?.stop();
      setRunning(false);
      router.push(`/inventar/t/${encodeURIComponent(code)}`);
      return;
    }
    const hit = await lookupCode(code);
    setHits((prev) => (prev.some((h) => h.code === hit.code) ? prev : [hit, ...prev]));
    setStatus(hit.found ? `Erfasst: ${hit.name}` : `Unbekannter Code: ${hit.code}`);
    if (navigator.vibrate) navigator.vibrate(60);
  }

  async function start() {
    setStatus("Kamera wird gestartet …");
    try {
      const { BrowserMultiFormatReader } = await import("@zxing/browser");
      const reader = new BrowserMultiFormatReader();
      controlsRef.current = await reader.decodeFromConstraints(
        { video: { facingMode: { ideal: "environment" } }, audio: false },
        videoRef.current!,
        (result) => {
          if (result) void handle(result.getText());
        },
      );
      setRunning(true);
      setStatus("Halte den QR-Code oder Barcode in den Rahmen.");
    } catch (e) {
      setStatus(
        e instanceof Error && /Permission|NotAllowed/i.test(e.name + e.message)
          ? "Kein Zugriff auf die Kamera. Bitte die Kamera für diese Seite erlauben."
          : "Die Kamera konnte nicht gestartet werden. Nutze die Eingabe unten.",
      );
    }
  }

  function stop() {
    controlsRef.current?.stop();
    setRunning(false);
    setStatus("");
  }

  async function readNfc() {
    try {
      const Reader = (window as unknown as { NDEFReader: new () => { scan(): Promise<void>; onreading: ((e: { message: { records: { recordType: string; data: DataView }[] } }) => void) | null } }).NDEFReader;
      const reader = new Reader();
      await reader.scan();
      setStatus("NFC bereit – halte den Tag an das Handy.");
      reader.onreading = (event) => {
        for (const record of event.message.records) {
          if (record.recordType === "url" || record.recordType === "text") {
            void handle(new TextDecoder().decode(record.data));
          }
        }
      };
    } catch (e) {
      setStatus(`NFC nicht möglich: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="scanner">
        <video ref={videoRef} className="scanner__video" muted playsInline aria-label="Kamerabild" />
        {!running && <div className="scanner__placeholder">Kamera ist aus</div>}
        {running && <div className="scanner__frame" aria-hidden="true" />}
      </div>

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        {running ? (
          <button type="button" className="btn" onClick={stop}>Kamera stoppen</button>
        ) : (
          <button type="button" className="btn btn--primary" onClick={start}>Kamera starten</button>
        )}
        {nfc && <button type="button" className="btn" onClick={readNfc}>NFC-Tag lesen</button>}
        <label className="check">
          <input type="checkbox" checked={multi} onChange={(e) => setMulti(e.target.checked)} />
          Mehrfachscan (mehrere Geräte nacheinander erfassen)
        </label>
      </div>
      {status && <p role="status" className="notice notice--info">{status}</p>}

      <form
        className="toolbar"
        onSubmit={(e) => {
          e.preventDefault();
          if (manual.trim()) void handle(manual.trim());
          setManual("");
        }}
      >
        <div className="field" style={{ flex: "1 1 240px" }}>
          <label htmlFor="manual">Inventarnummer oder Code eingeben</label>
          <input id="manual" value={manual} onChange={(e) => setManual(e.target.value)} placeholder="z. B. INV-00012" autoComplete="off" />
        </div>
        <button type="submit" className="btn">Öffnen</button>
      </form>

      {multi && (
        <section className="card" aria-labelledby="h-erfasst">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <h2 id="h-erfasst" className="card__title">Erfasst ({hits.filter((h) => h.found).length})</h2>
            {hits.length > 0 && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {hits.some((h) => h.found) && (
                  <a className="btn" href={`/inventar/etiketten?ids=${hits.filter((h) => h.found).map((h) => h.id).join(",")}`}>Etiketten drucken</a>
                )}
                <button type="button" className="btn" onClick={() => setHits([])}>Liste leeren</button>
              </div>
            )}
          </div>
          {hits.length === 0 && <p className="muted" style={{ margin: 0 }}>Noch nichts gescannt.</p>}
          <ul className="list">
            {hits.map((h) => (
              <li key={h.code} className="list__row">
                {h.found ? (
                  <a href={`/inventar/${h.id}`}>{h.name} <span className="muted">({h.inventoryNumber})</span></a>
                ) : (
                  <span className="muted">Unbekannt: {h.code}</span>
                )}
                {h.condition && <span className="chip chip--neutral">{conditionLabel(h.condition)}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
