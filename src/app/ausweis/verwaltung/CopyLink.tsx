"use client";

import { useState, useSyncExternalStore } from "react";

const noop = () => () => {};

/** Besucher-Link anzeigen, kopieren oder teilen. */
export function CopyLink({ path }: { path: string }) {
  const origin = useSyncExternalStore(noop, () => window.location.origin, () => "");
  const [state, setState] = useState<"" | "ok" | "fehler">("");
  const url = `${origin}${path}`;
  return (
    <span style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
      <code className="copy-link" style={{ fontSize: 12, wordBreak: "break-all" }}>{url}</code>
      <button type="button" className="btn" onClick={() => navigator.clipboard.writeText(url).then(() => setState("ok"), () => setState("fehler"))}>Link kopieren</button>
      <a className="btn" href={path} target="_blank" rel="noopener noreferrer">Öffnen</a>
      {state && <span role="status" className="muted" style={{ fontSize: 13 }}>{state === "ok" ? "Kopiert." : "Kopieren nicht möglich – Link markieren und kopieren."}</span>}
    </span>
  );
}
