"use client";

import { useEffect, useRef, useState } from "react";
import type { IScannerControls } from "@zxing/browser";
import { classifyScan } from "@/lib/scan";
import { packScan, type PackScanResult } from "../../actions";

type Step = "auto" | "gepackt" | "zurueck";

/**
 * Packliste per Kamera abhaken: Jeder erkannte Geräte-Code hakt den nächsten
 * offenen Schritt ab (oder fest „Einpacken“ bzw. „Zurück“). Die Kamera läuft weiter,
 * damit man viele Geräte nacheinander scannen kann.
 */
export function PackScanner({ orderId }: { orderId: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const lastRef = useRef<{ code: string; at: number } | null>(null);
  const stepRef = useRef<Step>("auto");
  const [step, setStep] = useState<Step>("auto");
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState("");
  const [log, setLog] = useState<(PackScanResult & { at: number })[]>([]);
  const [manual, setManual] = useState("");

  useEffect(() => {
    stepRef.current = step;
  }, [step]);
  useEffect(() => () => controlsRef.current?.stop(), []);

  async function handle(raw: string, manualEntry = false) {
    const target = classifyScan(raw, window.location.origin);
    if (!target || target.kind !== "geraet") {
      setStatus("Das ist kein Geräte-Code.");
      return;
    }
    const now = Date.now();
    if (!manualEntry && lastRef.current && lastRef.current.code === target.code && now - lastRef.current.at < 3000) return;
    lastRef.current = { code: target.code, at: now };
    const r = await packScan(orderId, target.code, stepRef.current);
    setLog((prev) => [{ ...r, at: now + Math.random() }, ...prev].slice(0, 30));
    setStatus(r.text);
    if (navigator.vibrate) navigator.vibrate(r.ok && !r.already ? 60 : [40, 60, 40]);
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
      setStatus("Halte die Geräte-Etiketten nacheinander in den Rahmen.");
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

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <fieldset className="segmented" aria-label="Was wird abgehakt?">
        {([["auto", "Automatisch"], ["gepackt", "Einpacken"], ["zurueck", "Zurück"]] as const).map(([v, l]) => (
          <label key={v} className={`segmented__opt${step === v ? " is-active" : ""}`}>
            <input type="radio" name="step" value={v} checked={step === v} onChange={() => setStep(v)} />
            {l}
          </label>
        ))}
      </fieldset>
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>
        {step === "auto" ? "Automatisch: Noch nicht eingepackte Geräte werden als eingepackt, eingepackte als zurückgebracht abgehakt." : step === "gepackt" ? "Jedes gescannte Gerät wird als eingepackt abgehakt." : "Jedes gescannte Gerät wird als zurückgebracht abgehakt."}
      </p>

      <div className="scanner">
        <video ref={videoRef} className="scanner__video" muted playsInline aria-label="Kamerabild" />
        {!running && <div className="scanner__placeholder">Kamera ist aus</div>}
        {running && <div className="scanner__frame" aria-hidden="true" />}
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        {running ? (
          <button type="button" className="btn" onClick={stop}>Kamera stoppen</button>
        ) : (
          <button type="button" className="btn btn--primary" onClick={start}>Kamera starten</button>
        )}
      </div>
      {status && <p role="status" className="notice notice--info">{status}</p>}

      <form
        className="toolbar"
        onSubmit={(e) => {
          e.preventDefault();
          if (manual.trim()) void handle(manual.trim(), true);
          setManual("");
        }}
      >
        <div className="field" style={{ flex: "1 1 220px" }}>
          <label htmlFor="pack-manual">Inventarnummer eingeben</label>
          <input id="pack-manual" value={manual} onChange={(e) => setManual(e.target.value)} placeholder="z. B. INV-00012" autoComplete="off" />
        </div>
        <button type="submit" className="btn">Abhaken</button>
      </form>

      {log.length > 0 && (
        <section className="card" aria-labelledby="h-scanlog">
          <h2 id="h-scanlog" className="card__title">Gescannt</h2>
          <ul className="list">
            {log.map((l) => (
              <li key={l.at} className="list__row">
                <span>{l.text}</span>
                <span className={`chip ${l.ok && !l.already ? "chip--ok" : l.ok ? "chip--neutral" : "chip--warn"}`}>
                  {l.ok ? (l.already ? "schon erledigt" : "abgehakt") : "nicht abgehakt"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
