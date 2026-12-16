"use client";

import { useEffect, useRef, useState } from "react";
import { unlockWithPin } from "@/app/profil/sicherheit/actions";

const KEY = "ak-letzte-aktivitaet";

/**
 * Bildschirmsperre mit PIN: Nach der eingestellten Zeit ohne Benutzung (auch nach dem Wiederöffnen der App)
 * verdeckt sie die App, bis die PIN eingegeben ist. 5 Fehlversuche melden ab (prüft der Server).
 */
export function LockScreen({ minutes }: { minutes: number }) {
  const [locked, setLocked] = useState(false);
  const [pin, setPin] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const limit = minutes * 60_000;
  const lockedRef = useRef(false);

  useEffect(() => {
    const now = () => Date.now();
    const last = Number(localStorage.getItem(KEY) || "0");
    // Beim Öffnen prüfen, ob die App zu lange unbenutzt war (Zeitstempel liegt erst im Browser vor)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (last && now() - last > limit) { lockedRef.current = true; setLocked(true); }
    else localStorage.setItem(KEY, String(now()));

    const touch = () => { if (!lockedRef.current) localStorage.setItem(KEY, String(now())); };
    const check = () => {
      const l = Number(localStorage.getItem(KEY) || "0");
      if (!lockedRef.current && l && now() - l > limit) { lockedRef.current = true; setLocked(true); }
    };
    const events = ["pointerdown", "keydown", "scroll", "touchstart"] as const;
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    document.addEventListener("visibilitychange", check);
    const t = window.setInterval(check, 15_000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, touch));
      document.removeEventListener("visibilitychange", check);
      window.clearInterval(t);
    };
  }, [limit]);

  if (!locked) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await unlockWithPin(pin);
    setBusy(false);
    setPin("");
    if (r.ok) {
      lockedRef.current = false;
      localStorage.setItem(KEY, String(Date.now()));
      setMsg("");
      setLocked(false);
    } else {
      setMsg(r.remaining !== undefined ? `Falsche PIN. Noch ${r.remaining} Versuch(e), danach wirst du abgemeldet.` : "PIN konnte nicht geprüft werden.");
    }
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="lock-title" className="lockscreen">
      <form onSubmit={submit} className="card lockscreen__card">
        <h2 id="lock-title" className="card__title">AK Technik Center ist gesperrt</h2>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>Gib deine PIN ein, um weiterzumachen.</p>
        <input aria-label="PIN" type="password" inputMode="numeric" autoComplete="off" pattern="[0-9]*" maxLength={8} autoFocus
          value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} className="lockscreen__pin" />
        <button type="submit" className="btn btn--primary" disabled={busy || pin.length < 4}>{busy ? "Wird geprüft …" : "Entsperren"}</button>
        {msg && <p role="alert" className="notice notice--error" style={{ margin: 0 }}>{msg}</p>}
        <a href="/anmelden" className="muted" style={{ fontSize: 13 }} onClick={() => localStorage.removeItem(KEY)}>PIN vergessen? Neu anmelden</a>
      </form>
    </div>
  );
}
