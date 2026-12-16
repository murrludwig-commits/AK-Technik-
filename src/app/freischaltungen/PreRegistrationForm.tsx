"use client";

import { useState } from "react";
import { ActionForm } from "@/components/form/ActionForm";
import { Field, SelectField } from "@/components/form/Field";
import type { ActionResult } from "@/lib/action-result";

type Action = (prev: ActionResult, form: FormData) => Promise<ActionResult>;

export function PreRegistrationForm({ action, roles }: { action: Action; roles: { id: string; name: string }[] }) {
  const [type, setType] = useState("schueler");
  return (
    <ActionForm action={action} submitLabel="E-Mail freischalten" pendingLabel="Wird freigeschaltet …">
      <Field label="E-Mail-Adresse" name="email" type="email" required hint="Zum Beispiel x.y@outlook.de" />
      <div className="form__row">
        <Field label="Vorname" name="first_name" required maxLength={60} />
        <Field label="Nachname" name="last_name" required maxLength={60} />
      </div>
      <div className="form__row">
        <SelectField label="Rolle" name="role_id" required defaultValue={roles.find((r) => r.name === "Mitglied")?.id ?? ""}>
          <option value="" disabled>Bitte wählen</option>
          {roles.map((r) => (
            <option key={r.id} value={r.id}>{r.name}</option>
          ))}
        </SelectField>
        <SelectField label="Lehrer oder Schüler" name="person_type" required value={type} onChange={(e) => setType(e.currentTarget.value)}>
          <option value="schueler">Schüler/in</option>
          <option value="lehrer">Lehrer/in</option>
        </SelectField>
      </div>
      {type === "schueler" && (
        <div className="form__row">
          <Field label="Klassenstufe (optional)" name="class_level" type="number" min={1} max={13} inputMode="numeric" hint="Zum Beispiel 7" />
          <Field label="Klasse (optional)" name="class_label" maxLength={10} hint="Zum Beispiel 7b" />
        </div>
      )}
    </ActionForm>
  );
}
