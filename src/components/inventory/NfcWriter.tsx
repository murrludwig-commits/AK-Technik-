"use client";

import { useEffect, useState } from "react";

interface NdefWriter {
  write(message: { records: { recordType: string; data: string }[] }): Promise<void>;
}

/**
 * NFC-Tag beschreiben (Web NFC). Wird nur angezeigt, wenn der Browser es kann –
 * derzeit Chrome auf Android. Auf iPhone/iPad/PC erscheint nichts (keine toten Buttons).
 */
export function NfcWriter({ url }: { url: string }) {
  const [supported, setSupported] = useState(false);
  const [state, setState] = useState<"idle" | "waiting" | "ok" | "error">("idle");
  const [message, setMessage] = useState("");

  useEffect(() => {
    // Erst nach dem Laden im Browser bekannt, deshalb hier gesetzt.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSupported(typeof window !== "undefined" && "NDEFReader" in window);
  }, []);

  if (!supported) return null;

  async function write() {
    setState("waiting");
    setMessage("Halte jetzt den NFC-Tag an die Rückseite des Handys …");
    try {
      const Reader = (window as unknown as { NDEFReader: new () => NdefWriter }).NDEFReader;
      await new Reader().write({ records: [{ recordType: "url", data: url }] });
      setState("ok");
      setMessage("NFC-Tag beschrieben. Beim Antippen öffnet sich dieses Gerät.");
    } catch (e) {
      setState("error");
      setMessage(`NFC fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <button type="button" className="btn" onClick={write} disabled={state === "waiting"}>
        NFC-Tag beschreiben
      </button>
      {message && (
        <p role="status" className={`notice ${state === "error" ? "notice--error" : state === "ok" ? "notice--ok" : "notice--info"}`}>
          {message}
        </p>
      )}
    </div>
  );
}
