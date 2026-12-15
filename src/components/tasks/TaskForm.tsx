import { ActionForm } from "@/components/form/ActionForm";
import { Field, SelectField } from "@/components/form/Field";
import { PRIORITIES } from "@/lib/orders";
import { RECURRENCE } from "@/lib/tasks";
import { isoToBerlinLocal } from "@/lib/time";
import { saveTask } from "@/app/aufgaben/actions";

export interface TaskValues {
  id?: string;
  title?: string;
  description?: string;
  type_id?: string | null;
  priority?: string;
  due_at?: string | null;
  order_id?: string | null;
  team_id?: string | null;
  responsible_id?: string | null;
  open_for_volunteers?: boolean;
  max_volunteers?: number | null;
  needs_approval?: boolean;
  recurrence?: string;
}

type Opt = { id: string; name: string };
const v = (x: unknown) => (x === null || x === undefined ? "" : String(x));

export function TaskForm({ task, assignees = [], types, members, teams, orders }: { task?: TaskValues; assignees?: string[]; types: Opt[]; members: Opt[]; teams: Opt[]; orders: Opt[] }) {
  return (
    <ActionForm action={saveTask} submitLabel={task?.id ? "Änderungen speichern" : "Aufgabe anlegen"}>
      {task?.id && <input type="hidden" name="task_id" value={task.id} />}
      <fieldset className="fieldset">
        <legend>Aufgabe</legend>
        <Field label="Titel" name="title" required minLength={2} maxLength={120} defaultValue={v(task?.title)} />
        <div className="field">
          <label htmlFor="description">Beschreibung</label>
          <textarea id="description" name="description" rows={3} maxLength={4000} defaultValue={v(task?.description)} />
        </div>
        <div className="form__row">
          <SelectField label="Aufgabentyp" name="type_id" defaultValue={v(task?.type_id)}>
            <option value="">– keiner –</option>
            {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </SelectField>
          <SelectField label="Priorität" name="priority" defaultValue={task?.priority ?? "mittel"}>
            {PRIORITIES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </SelectField>
          <Field label="Frist (optional)" name="due_at" type="datetime-local" defaultValue={isoToBerlinLocal(task?.due_at)} />
        </div>
        <div className="form__row">
          <SelectField label="Gehört zu Auftrag (optional)" name="order_id" defaultValue={v(task?.order_id)}>
            <option value="">– keinem –</option>
            {orders.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </SelectField>
          <SelectField label="Wiederholung" name="recurrence" defaultValue={task?.recurrence ?? "keine"}>
            {RECURRENCE.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
          </SelectField>
        </div>
      </fieldset>

      <fieldset className="fieldset">
        <legend>Verteilung</legend>
        <div className="form__row">
          <SelectField label="Verantwortlich / Abnahme" name="responsible_id" defaultValue={v(task?.responsible_id)}>
            <option value="">– niemand –</option>
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </SelectField>
          <SelectField label="Team (optional)" name="team_id" defaultValue={v(task?.team_id)}>
            <option value="">– kein Team –</option>
            {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </SelectField>
        </div>
        {members.length > 0 && (
          <div>
            <span className="field-label">Zuweisen an</span>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: "0 16px" }}>
              {members.map((m) => (
                <label key={m.id} className="check">
                  <input type="checkbox" name="assignees" value={m.id} defaultChecked={assignees.includes(m.id)} />
                  {m.name}
                </label>
              ))}
            </div>
          </div>
        )}
        <div className="form__row">
          <label className="check"><input type="checkbox" name="open_for_volunteers" defaultChecked={task?.open_for_volunteers} /> Offen für Freiwillige</label>
          <Field label="Höchstzahl Personen (optional)" name="max_volunteers" type="number" min={1} max={50} defaultValue={v(task?.max_volunteers)} />
        </div>
        <label className="check"><input type="checkbox" name="needs_approval" defaultChecked={task?.needs_approval} /> Erledigung muss von Verantwortlichen abgenommen werden</label>
      </fieldset>
    </ActionForm>
  );
}
