"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { browserClient } from "@/lib/supabase/browser";

/** Weitere Anmeldewege – nur die, die im Supabase-Projekt eingeschaltet sind. */
export function LoginExtras({ url, publishableKey, google, apple, passkeys }: { url: string; publishableKey: string; google: boolean; apple: boolean; passkeys: boolean }) {
  const router = useRouter();
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  if (!google && !apple && !passkeys) return null;

  async function oauth(provider: "google" | "apple") {
    setBusy(true);
    const sb = browserClient(url, publishableKey);
    const { error } = await sb.auth.signInWithOAuth({ provider, options: { redirectTo: `${window.location.origin}/auth/confirm` } });
    if (error) { setMsg(`Anmeldung nicht möglich: ${error.message}`); setBusy(false); }
  }

  async function passkey() {
    setBusy(true); setMsg("");
    const sb = browserClient(url, publishableKey);
    const { error } = await sb.auth.signInWithPasskey();
    setBusy(false);
    if (error) { setMsg(/cancel|NotAllowed/i.test(error.message) ? "Abgebrochen." : `Anmeldung mit Passkey nicht möglich: ${error.message}`); return; }
    router.replace("/");
    router.refresh();
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <p className="muted" style={{ margin: 0, fontSize: 13, textAlign: "center" }}>oder</p>
      {passkeys && "PublicKeyCredential" in globalThis && <button type="button" className="btn" disabled={busy} onClick={() => void passkey()}>Mit Passkey anmelden (Face ID / Fingerabdruck)</button>}
      {google && <button type="button" className="btn" disabled={busy} onClick={() => void oauth("google")}>Mit Google anmelden</button>}
      {apple && <button type="button" className="btn" disabled={busy} onClick={() => void oauth("apple")}>Mit Apple anmelden</button>}
      {msg && <p role="alert" className="notice notice--error" style={{ margin: 0 }}>{msg}</p>}
    </div>
  );
}
