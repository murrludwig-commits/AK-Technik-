"use client";

import { useState, useTransition } from "react";
import { renewCalendarFeed } from "../actions";

/** Abo-Link erzeugen und einmalig anzeigen (danach ist nur noch der Hash gespeichert). */
export function FeedLink({ hasFeed }: { hasFeed: boolean }) {
  const [url, setUrl] = useState("");
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();

  function renew() {
    if (hasFeed && !url && !confirm("Der bisherige Abo-Link wird ungültig. Handys, die ihn nutzen, müssen den neuen Link eintragen. Fortfahren?")) return;
    start(async () => {
      const r = await renewCalendarFeed();
      if (!r.ok || !r.token) {
        setMsg(r.error ?? "Der Link konnte nicht erstellt werden.");
        return;
      }
      setUrl(`${window.location.origin}/abo/${r.token}.ics`);
      setMsg("");
    });
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setMsg("Link kopiert.");
    } catch {
      setMsg("Kopieren nicht möglich – bitte den Link markieren und kopieren.");
    }
  }

  const webcal = url.replace(/^https?:/, "webcal:");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {url ? (
        <>
          <p className="notice notice--ok" style={{ margin: 0 }}>Dein Abo-Link ist fertig. <strong>Er wird nur jetzt angezeigt</strong> – trage ihn gleich ein oder kopiere ihn.</p>
          <div className="field">
            <label htmlFor="feed-url">Abo-Link</label>
            <input id="feed-url" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <a className="btn btn--primary" href={webcal}>Im Kalender abonnieren</a>
            <button type="button" className="btn" onClick={copy}>Link kopieren</button>
            <a className="btn" href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`} target="_blank" rel="noreferrer">Google Kalender</a>
          </div>
        </>
      ) : (
        <button type="button" className="btn btn--primary" onClick={renew} disabled={pending} style={{ alignSelf: "flex-start" }}>
          {pending ? "…" : hasFeed ? "Neuen Abo-Link erstellen" : "Abo-Link erstellen"}
        </button>
      )}
      {msg && <p role="status" className="muted" style={{ margin: 0 }}>{msg}</p>}
    </div>
  );
}
