"use client";

import { useEffect, useRef, useState } from "react";
import type { IScannerControls } from "@zxing/browser";

/** Wiederverwendbarer Kamera-Scanner (QR/Barcode) – meldet jeden erkannten Text. */
export function CameraScanner({ onText, autoStopOnFirst = true }: { onText: (text: string) => void; autoStopOnFirst?: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const onTextRef = useRef(onText);
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState("");

  useEffect(() => {
    onTextRef.current = onText;
  }, [onText]);
  useEffect(() => () => controlsRef.current?.stop(), []);

  async function start() {
    setStatus("Kamera wird gestartet …");
    try {
      const { BrowserQRCodeReader } = await import("@zxing/browser");
      controlsRef.current = await new BrowserQRCodeReader().decodeFromConstraints(
        { video: { facingMode: { ideal: "environment" } }, audio: false },
        videoRef.current!,
        (result) => {
          if (!result) return;
          if (autoStopOnFirst) {
            controlsRef.current?.stop();
            setRunning(false);
          }
          onTextRef.current(result.getText());
        },
      );
      setRunning(true);
      setStatus("Halte den QR-Code des Ausweises in den Rahmen.");
    } catch (e) {
      setStatus(
        e instanceof Error && /Permission|NotAllowed/i.test(e.name + e.message)
          ? "Kein Zugriff auf die Kamera. Bitte die Kamera für diese Seite erlauben."
          : "Die Kamera konnte nicht gestartet werden.",
      );
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="scanner">
        <video ref={videoRef} className="scanner__video" muted playsInline aria-label="Kamerabild" />
        {!running && <div className="scanner__placeholder">Kamera ist aus</div>}
        {running && <div className="scanner__frame" aria-hidden="true" />}
      </div>
      <div>
        {running ? (
          <button type="button" className="btn" onClick={() => { controlsRef.current?.stop(); setRunning(false); setStatus(""); }}>
            Kamera stoppen
          </button>
        ) : (
          <button type="button" className="btn btn--primary" onClick={start}>Kamera starten</button>
        )}
      </div>
      {status && <p role="status" className="notice notice--info">{status}</p>}
    </div>
  );
}
