import { ActionForm } from "@/components/form/ActionForm";
import { Field, SelectField } from "@/components/form/Field";
import { CALENDARS, EVENT_KINDS } from "@/lib/calendar";
import { addDays, berlinDay, isoToBerlinLocal } from "@/lib/time";
import { saveEvent } from "@/app/kalender/actions";

export interface EventValues {
  id?: string;
  calendar_key?: string;
  title?: string;
  kind?: string;
  location?: string | null;
  description?: string;
  starts_at?: string;
  ends_at?: string;
  all_day?: boolean;
}

/** Termin anlegen/bearbeiten. Ganztägig: nur die Tage; sonst Uhrzeiten (deutsche Zeit). */
export function EventForm({ event, members, attendees = [], defaultDay }: { event?: EventValues; members: { id: string; name: string }[]; attendees?: string[]; defaultDay?: string }) {
  const allDay = event?.all_day ?? false;
  const dayFrom = event?.starts_at ? berlinDay(new Date(event.starts_at)) : defaultDay ?? "";
  const dayTo = event?.ends_at && allDay ? addDays(berlinDay(new Date(event.ends_at)), -1) : dayFrom;
  return (
    <ActionForm action={saveEvent} submitLabel={event?.id ? "Termin speichern" : "Termin anlegen"}>
      {event?.id && <input type="hidden" name="event_id" value={event.id} />}
      <Field label="Titel" name="title" required maxLength={120} defaultValue={event?.title ?? ""} />
      <div className="form__row">
        <SelectField label="Kalender" name="calendar_key" defaultValue={event?.calendar_key ?? "ak"}>
          {CALENDARS.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
        </SelectField>
        <SelectField label="Art" name="kind" defaultValue={event?.kind ?? "eigener"}>
          {EVENT_KINDS.filter((k) => k.key !== "auftrag").map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
        </SelectField>
        <Field label="Ort (optional)" name="location" maxLength={120} defaultValue={event?.location ?? ""} />
      </div>

      <fieldset className="fieldset">
        <legend>Zeit</legend>
        <label className="check">
          <input type="checkbox" name="all_day" defaultChecked={allDay} />
          Ganztägig (z. B. Ferien, Projekttage) – dann zählen nur die Tage unten
        </label>
        <div className="form__row">
          <Field label="Erster Tag (ganztägig)" name="date_from" type="date" defaultValue={dayFrom} />
          <Field label="Letzter Tag (ganztägig)" name="date_to" type="date" defaultValue={dayTo} />
        </div>
        <div className="form__row">
          <Field label="Beginn (mit Uhrzeit)" name="starts_at" type="datetime-local" defaultValue={!allDay && event?.starts_at ? isoToBerlinLocal(event.starts_at) : defaultDay ? `${defaultDay}T13:15` : ""} />
          <Field label="Ende (mit Uhrzeit)" name="ends_at" type="datetime-local" defaultValue={!allDay && event?.ends_at ? isoToBerlinLocal(event.ends_at) : defaultDay ? `${defaultDay}T14:00` : ""} />
        </div>
      </fieldset>

      <div className="field">
        <label htmlFor="description">Notizen</label>
        <textarea id="description" name="description" rows={3} maxLength={4000} defaultValue={event?.description ?? ""} />
      </div>

      {members.length > 0 && (
        <fieldset className="fieldset">
          <legend>Teilnehmende einladen</legend>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: "0 16px" }}>
            {members.map((m) => (
              <label key={m.id} className="check">
                <input type="checkbox" name="attendees" value={m.id} defaultChecked={attendees.includes(m.id)} />
                {m.name}
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </ActionForm>
  );
}
