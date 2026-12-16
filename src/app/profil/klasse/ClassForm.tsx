"use client";

import { useState } from "react";
import { ActionForm } from "@/components/form/ActionForm";
import { Field, SelectField } from "@/components/form/Field";
import type { ActionResult } from "@/lib/action-result";

type Action = (prev: ActionResult, form: FormData) => Promise<ActionResult>;

export function ClassForm({ action }: { action: Action }) {
  const [type, setType] = useState("schueler");
  return (
    <ActionForm action={action} submitLabel="Speichern und weiter" pendingLabel="Wird gespeichert …">
      <SelectField label="Ich bin" name="person_type" required value={type} onChange={(e) => setType(e.currentTarget.value)}>
        <option value="schueler">Schüler/in</option>
        <option value="lehrer">Lehrer/in</option>
      </SelectField>
      {type === "schueler" ? (
        <div className="form__row">
          <Field label="Klassenstufe" name="class_level" type="number" min={1} max={13} inputMode="numeric" required hint="Zum Beispiel 7" />
          <Field label="Klasse" name="class_label" maxLength={10} hint="Zum Beispiel 7b (optional)" />
        </div>
      ) : (
        <p className="notice notice--info" style={{ margin: 0 }}>Lehrer/innen werden nicht automatisch entfernt.</p>
      )}
    </ActionForm>
  );
}
