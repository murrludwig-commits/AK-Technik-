"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { confirmTotp, startTotp, type TotpStart } from "@/app/profil/sicherheit/actions";

/** Einrichtung der Zwei-Faktor-Anmeldung: QR-Code scannen, Code bestätigen. */
export function TotpSetup() {
  const router = useRouter();
  const [start, setStart] = useState<TotpStart | null>(null);
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState("");
  const [pending, run] = useTransition();

  if (!start) {
    return (
      <>
        <button type="button" className="btn btn--primary" disabled={pending} style={{ alignSelf: "flex-start" }}
          onClick={() => run(async () => { const s = await startTotp(); setMsg(s.error ?? ""); if (!s.error) setStart(s); })}>
          {pending ? "Wird vorbereitet …" : "Zwei-Faktor-Anmeldung einrichten"}
        </button>
        {msg && <p role="status" className="notice notice--info" style={{ margin: 0 }}>{msg}</p>}
      </>
    );
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <ol className="muted" style={{ margin: 0, paddingLeft: 18, fontSize: 14, lineHeight: 1.6 }}>
        <li>Installiere eine Authenticator-App (z. B. Google Authenticator oder Microsoft Authenticator).</li>
        <li>Scanne in der App diesen QR-Code – oder tippe den Schlüssel darunter ein.</li>
        <li>Gib den 6-stelligen Code aus der App ein.</li>
      </ol>
      {/* eslint-disable-next-line @next/next/no-img-element -- QR-Code als SVG-Daten von Supabase */}
      <img src={start.qr} alt="QR-Code für die Authenticator-App" width={180} height={180} style={{ background: "#fff", borderRadius: 8, padding: 8 }} />
      <code style={{ wordBreak: "break-all", fontSize: 13 }}>{start.secret}</code>
      <div className="field">
        <label htmlFor="totp-code">Code aus der App</label>
        <input id="totp-code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} />
      </div>
      <button type="button" className="btn btn--primary" disabled={pending}
        onClick={() => run(async () => {
          const r = await confirmTotp(start.factorId, code);
          if (r.ok) { setMsg("Eingerichtet! Ab jetzt fragt die App bei jeder Anmeldung nach dem Code."); setStart(null); router.refresh(); }
          else setMsg(r.error ?? "Fehler");
        })}>
        {pending ? "Wird geprüft …" : "Bestätigen"}
      </button>
      {msg && <p role="status" className="notice notice--info" style={{ margin: 0 }}>{msg}</p>}
    </div>
  );
}
