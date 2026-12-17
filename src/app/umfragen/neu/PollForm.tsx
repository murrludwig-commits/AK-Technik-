"use client";

import { useState } from "react";
import { ActionForm } from "@/components/form/ActionForm";
import { createPoll } from "../actions";

/** Neue Umfrage: Abstimmung (Antworten) oder Terminfindung (Datum + Uhrzeit je Vorschlag). */
export function PollForm() {
  const [kind, setKind] = useState<"abstimmung" | "termin">("abstimmung");
  const [rows, setRows] = useState(3);
  const [anonymous, setAnonymous] = useState(false);

  return (
    <ActionForm action={createPoll} submitLabel="Umfrage starten" pendingLabel="Wird angelegt …">
      <fieldset className="segmented" aria-label="Art der Umfrage">
        {([["abstimmung", "Abstimmung"], ["termin", "Terminfindung"]] as const).map(([v, l]) => (
          <label key={v} className={`segmented__opt${kind === v ? " is-active" : ""}`}>
            <input type="radio" name="kind" value={v} checked={kind === v} onChange={() => setKind(v)} />
            {l}
          </label>
        ))}
      </fieldset>
      <div className="field">
        <label htmlFor="p-title">Frage / Titel</label>
        <input id="p-title" name="title" required minLength={3} maxLength={120} placeholder={kind === "termin" ? "z. B. Wann proben wir fürs Konzert?" : "z. B. Welche T-Shirt-Farbe?"} />
      </div>
      <div className="field">
        <label htmlFor="p-desc">Beschreibung (optional)</label>
        <textarea id="p-desc" name="description" maxLength={1000} rows={2} />
      </div>

      <fieldset className="poll-options">
        <legend>{kind === "termin" ? "Terminvorschläge" : "Antworten"}</legend>
        {Array.from({ length: rows }, (_, i) => (
          <div key={`${kind}-${i}`} className="poll-options__row">
            {kind === "termin" && (
              <input type="datetime-local" name={`time_${i}`} aria-label={`Vorschlag ${i + 1}: Datum und Uhrzeit`} required={i < 2} />
            )}
            <input name={`option_${i}`} maxLength={120} aria-label={kind === "termin" ? `Vorschlag ${i + 1}: Notiz (optional)` : `Antwort ${i + 1}`}
              placeholder={kind === "termin" ? "Notiz (optional), z. B. „in der Aula“" : `Antwort ${i + 1}`} required={kind === "abstimmung" && i < 2} />
          </div>
        ))}
        {rows < 20 && <button type="button" className="btn" onClick={() => setRows((r) => Math.min(20, r + 1))}>+ {kind === "termin" ? "Vorschlag" : "Antwort"} hinzufügen</button>}
      </fieldset>

      <div className="field">
        <label htmlFor="p-close">Abstimmen bis (optional)</label>
        <input id="p-close" type="datetime-local" name="closes_at" />
        <span className="muted" style={{ fontSize: 12 }}>24 Stunden vorher bekommen alle, die noch nicht abgestimmt haben, eine Erinnerung.</span>
      </div>
      {kind === "abstimmung" && (
        <label className="check"><input type="checkbox" name="multiple" /> Mehrere Antworten erlauben</label>
      )}
      <label className="check">
        <input type="checkbox" name="anonymous" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} /> Anonym
      </label>
      {anonymous && (
        <p className="muted" style={{ margin: 0, fontSize: 12, lineHeight: 1.5 }}>
          Niemand – auch keine Admins – sieht, wer was gewählt hat. Gespeichert wird nur, dass jemand abgestimmt hat (für die Erinnerung). Eine anonyme Stimme kann danach nicht mehr geändert werden.
        </p>
      )}
    </ActionForm>
  );
}
