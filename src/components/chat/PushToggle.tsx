"use client";

import { useEffect, useState } from "react";
import { pushPublicKey, removePushSubscription, savePushSubscription } from "@/app/benachrichtigungen/push-actions";

type State = "laden" | "nicht-moeglich" | "ios-installieren" | "blockiert" | "aus" | "an" | "fehlt-schluessel";

const b64url = (buf: ArrayBuffer | null) => (buf ? btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : "");
function keyBytes(base64: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Push-Meldungen auf diesem Gerät ein- oder ausschalten. */
export function PushToggle() {
  const [state, setState] = useState<State>("laden");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        setState(ios && !standalone ? "ios-installieren" : "nicht-moeglich");
        return;
      }
      if (Notification.permission === "denied") { setState("blockiert"); return; }
      const reg = await navigator.serviceWorker.register("/sw.js");
      const sub = await reg.pushManager.getSubscription();
      setState(sub ? "an" : "aus");
    })().catch(() => setState("nicht-moeglich"));
  }, []);

  async function enable() {
    setBusy(true); setMsg(null);
    try {
      const key = await pushPublicKey();
      if (!key) { setState("fehlt-schluessel"); return; }
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setState(perm === "denied" ? "blockiert" : "aus"); return; }
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
      const r = await savePushSubscription({ endpoint: sub.endpoint, p256dh: b64url(sub.getKey("p256dh")), auth: b64url(sub.getKey("auth")), ua: navigator.userAgent });
      if (!r.ok) { await sub.unsubscribe(); setMsg(r.error ?? "Fehler"); return; }
      setState("an");
      setMsg("Push ist auf diesem Gerät eingeschaltet. Neue Meldungen kommen auch, wenn die App geschlossen ist.");
    } catch (e) {
      setMsg(`Einschalten fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`);
    } finally { setBusy(false); }
  }

  async function disable() {
    setBusy(true); setMsg(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) { await removePushSubscription(sub.endpoint); await sub.unsubscribe(); }
      setState("aus");
      setMsg("Push ist auf diesem Gerät ausgeschaltet.");
    } finally { setBusy(false); }
  }

  const text: Record<State, string> = {
    laden: "Wird geprüft …",
    "nicht-moeglich": "Dieser Browser unterstützt keine Push-Meldungen.",
    "ios-installieren": "Auf dem iPhone/iPad gehen Push-Meldungen nur, wenn die App installiert ist: in Safari auf „Teilen“ → „Zum Home-Bildschirm“, dann die App von dort öffnen und hier einschalten.",
    blockiert: "Meldungen sind für diese Seite im Browser blockiert. Bitte in den Browser- bzw. Handy-Einstellungen erlauben.",
    aus: "Push ist auf diesem Gerät aus.",
    an: "Push ist auf diesem Gerät an.",
    "fehlt-schluessel": "Der Push-Dienst wird gerade eingerichtet. Bitte in ein bis zwei Minuten noch einmal versuchen.",
  };

  return (
    <div className="form">
      <p className="text-soft" style={{ margin: 0 }}>{text[state]}</p>
      <div className="form__actions">
        {(state === "aus" || state === "fehlt-schluessel") && <button type="button" className="btn btn--primary" onClick={enable} disabled={busy}>{busy ? "…" : "Push auf diesem Gerät einschalten"}</button>}
        {state === "an" && <button type="button" className="btn" onClick={disable} disabled={busy}>{busy ? "…" : "Push auf diesem Gerät ausschalten"}</button>}
      </div>
      {msg && <p role="status" className="notice notice--ok">{msg}</p>}
    </div>
  );
}
