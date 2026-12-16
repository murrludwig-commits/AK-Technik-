"use client";

import { useCallback, useEffect, useState } from "react";
import { browserClient } from "@/lib/supabase/browser";

interface Passkey { id: string; friendly_name?: string | null; created_at?: string; last_used_at?: string | null }

/** Passkeys (Face ID, Fingerabdruck, Geräte-PIN) für die Anmeldung ohne Passwort verwalten. */
export function Passkeys({ url, publishableKey }: { url: string; publishableKey: string }) {
  const [list, setList] = useState<Passkey[] | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const supported = typeof window !== "undefined" && "PublicKeyCredential" in window;

  const load = useCallback(async () => {
    const sb = browserClient(url, publishableKey);
    const { data, error } = await sb.auth.passkey.list();
    if (error) { setMsg(`Liste nicht verfügbar: ${error.message}`); setList([]); return; }
    setList((data ?? []) as Passkey[]);
  }, [url, publishableKey]);

  useEffect(() => {
    // Liste nach dem ersten Anzeigen laden
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function add() {
    setBusy(true); setMsg("");
    const sb = browserClient(url, publishableKey);
    const { error } = await sb.auth.registerPasskey();
    setBusy(false);
    if (error) setMsg(error.message.includes("cancel") || error.message.includes("NotAllowed") ? "Abgebrochen." : `Nicht möglich: ${error.message}`);
    else { setMsg("Passkey gespeichert. Du kannst dich jetzt mit „Mit Passkey anmelden“ ohne Passwort anmelden."); void load(); }
  }

  async function remove(id: string) {
    setBusy(true);
    const sb = browserClient(url, publishableKey);
    const { error } = await sb.auth.passkey.delete({ passkeyId: id });
    setBusy(false);
    setMsg(error ? `Nicht möglich: ${error.message}` : "Passkey entfernt.");
    void load();
  }

  if (!supported) return <p className="muted" style={{ margin: 0 }}>Dieser Browser unterstützt keine Passkeys.</p>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {list === null ? <p className="muted" style={{ margin: 0 }}>Wird geladen …</p> : list.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>Noch kein Passkey.</p>
      ) : (
        <ul className="list">
          {list.map((p) => (
            <li key={p.id} className="list__row" style={{ alignItems: "center" }}>
              <span>{p.friendly_name || "Passkey"}{p.created_at ? <span className="muted" style={{ fontSize: 12 }}> · seit {new Date(p.created_at).toLocaleDateString("de-DE")}</span> : null}</span>
              <button type="button" className="btn" disabled={busy} onClick={() => void remove(p.id)}>Entfernen</button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="btn btn--primary" disabled={busy} onClick={() => void add()} style={{ alignSelf: "flex-start" }}>
        {busy ? "Bitte am Gerät bestätigen …" : "Passkey für dieses Gerät anlegen"}
      </button>
      {msg && <p role="status" className="notice notice--info" style={{ margin: 0 }}>{msg}</p>}
    </div>
  );
}
