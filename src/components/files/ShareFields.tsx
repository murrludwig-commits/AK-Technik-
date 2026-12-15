import { Field, SelectField } from "@/components/form/Field";

/** Felder für eine Freigabe an Person oder Team (mit optionalem Ablauf). */
export function ShareFields({ members, teams, self }: { members: { id: string; name: string }[]; teams: { id: string; name: string }[]; self: string }) {
  return (
    <>
      <div className="form__row">
        <SelectField label="Mit wem?" name="who" required defaultValue="">
          <option value="" disabled>– auswählen –</option>
          {members.filter((m) => m.id !== self).map((m) => <option key={m.id} value={`u:${m.id}`}>{m.name}</option>)}
          {teams.map((t) => <option key={t.id} value={`t:${t.id}`}>Team {t.name}</option>)}
        </SelectField>
        <Field label="Ablauf (optional)" name="expires" type="datetime-local" />
      </div>
      <label className="check"><input type="checkbox" name="can_edit" /> Darf bearbeiten (sonst nur ansehen)</label>
    </>
  );
}
