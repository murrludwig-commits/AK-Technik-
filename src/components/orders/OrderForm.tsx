import { ActionForm } from "@/components/form/ActionForm";
import { Field, SelectField } from "@/components/form/Field";
import { PRIORITIES } from "@/lib/orders";
import { isoToBerlinLocal } from "@/lib/time";
import { saveOrder } from "@/app/auftraege/actions";

export interface OrderValues {
  id?: string;
  title?: string;
  type_id?: string | null;
  priority?: string;
  location?: string | null;
  client?: string | null;
  lead_id?: string | null;
  starts_at?: string;
  ends_at?: string;
  setup_from?: string | null;
  teardown_until?: string | null;
  description?: string;
  requirements?: string;
  setup_plan?: string;
}

const v = (x: unknown) => (x === null || x === undefined ? "" : String(x));

/** Formular für Aufträge (Konzept §8.2). Zeiten in deutscher Zeit. */
export function OrderForm({ order, types, members }: { order?: OrderValues; types: { id: string; name: string }[]; members: { id: string; name: string }[] }) {
  return (
    <ActionForm action={saveOrder} submitLabel={order?.id ? "Änderungen speichern" : "Auftrag anlegen"}>
      {order?.id && <input type="hidden" name="order_id" value={order.id} />}
      <fieldset className="fieldset">
        <legend>Veranstaltung</legend>
        <Field label="Auftragsname" name="title" required minLength={2} maxLength={120} defaultValue={v(order?.title)} hint="z. B. „Weihnachtskonzert“" />
        <div className="form__row">
          <SelectField label="Auftragsart" name="type_id" defaultValue={v(order?.type_id)}>
            <option value="">– keine –</option>
            {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </SelectField>
          <SelectField label="Priorität" name="priority" defaultValue={order?.priority ?? "mittel"}>
            {PRIORITIES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </SelectField>
        </div>
        <div className="form__row">
          <Field label="Veranstaltungsort" name="location" maxLength={120} defaultValue={v(order?.location)} hint="z. B. Aula" />
          <Field label="Auftraggeber" name="client" maxLength={120} defaultValue={v(order?.client)} hint="z. B. Schulleitung, Musikfachschaft" />
        </div>
        <SelectField label="Verantwortlich" name="lead_id" defaultValue={v(order?.lead_id)}>
          <option value="">– noch offen –</option>
          {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </SelectField>
      </fieldset>

      <fieldset className="fieldset">
        <legend>Zeiten</legend>
        <div className="form__row">
          <Field label="Beginn" name="starts_at" type="datetime-local" required defaultValue={isoToBerlinLocal(order?.starts_at)} />
          <Field label="Ende" name="ends_at" type="datetime-local" required defaultValue={isoToBerlinLocal(order?.ends_at)} />
        </div>
        <div className="form__row">
          <Field label="Aufbau ab (optional)" name="setup_from" type="datetime-local" defaultValue={isoToBerlinLocal(order?.setup_from)} hint="Erscheint im AK-Technik-Kalender" />
          <Field label="Abbau bis (optional)" name="teardown_until" type="datetime-local" defaultValue={isoToBerlinLocal(order?.teardown_until)} />
        </div>
        <p className="muted" style={{ margin: 0, fontSize: 12 }}>Reservierte Geräte gelten automatisch vom Aufbau bis zum Abbau.</p>
      </fieldset>

      <fieldset className="fieldset">
        <legend>Technik</legend>
        {[
          ["description", "Beschreibung", order?.description, 3],
          ["requirements", "Technische Anforderungen", order?.requirements, 4],
          ["setup_plan", "Aufbauplan", order?.setup_plan, 4],
        ].map(([name, label, value, rows]) => (
          <div className="field" key={String(name)}>
            <label htmlFor={String(name)}>{String(label)}</label>
            <textarea id={String(name)} name={String(name)} rows={Number(rows)} maxLength={4000} defaultValue={v(value)} />
          </div>
        ))}
      </fieldset>
    </ActionForm>
  );
}
