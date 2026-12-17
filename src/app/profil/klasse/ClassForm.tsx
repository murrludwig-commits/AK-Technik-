"use client";

import { useState } from "react";
import { ActionForm } from "@/components/form/ActionForm";
import { Field, SelectField } from "@/components/form/Field";
import type { ActionResult } from "@/lib/action-result";

type Action = (prev: ActionResult, form: FormData) => Promise<ActionResult>;

export function ClassForm({ action, initial, submitLabel = "Speichern und weiter", allowTeacher = true }: {
  action: Action;
  initial?: { type: string; level: number | null; label: string | null };
  submitLabel?: string;
  /** Wechsel zu Lehrer/in anbieten (Schüler/innen dürfen das nur über die AK-Leitung) */
  allowTeacher?: boolean;
}) {
  const [type, setType] = useState(initial?.type === "lehrer" ? "lehrer" : "schueler");
  return (
    <ActionForm action={action} submitLabel={submitLabel} pendingLabel="Wird gespeichert …">
      <SelectField label="Ich bin" name="person_type" required value={type} onChange={(e) => setType(e.currentTarget.value)}>
        <option value="schueler">Schüler/in</option>
        {allowTeacher && <option value="lehrer">Lehrer/in</option>}
      </SelectField>
      {type === "schueler" ? (
        <div className="form__row">
          <Field label="Klassenstufe" name="class_level" type="number" min={initial?.type === "schueler" && initial.level ? initial.level : 1} max={13} inputMode="numeric" required hint="Zum Beispiel 7" defaultValue={initial?.level ?? undefined} />
          <Field label="Klasse" name="class_label" maxLength={10} hint="Zum Beispiel 7b (optional)" defaultValue={initial?.label ?? undefined} />
        </div>
      ) : (
        <p className="notice notice--info" style={{ margin: 0 }}>Lehrer/innen werden nicht automatisch entfernt.</p>
      )}
    </ActionForm>
  );
}
