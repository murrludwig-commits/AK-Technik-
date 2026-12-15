import { Field } from "./form/Field";
import { MIN_PASSWORD_LENGTH } from "@/lib/validation";

export function RegistrationFields({ withClass }: { withClass: boolean }) {
  return (
    <>
      <div className="form__row">
        <Field label="Vorname" name="first_name" autoComplete="given-name" required maxLength={60} />
        <Field label="Nachname" name="last_name" autoComplete="family-name" required maxLength={60} />
      </div>
      {withClass && (
        <div className="form__row">
          <Field label="Klassenstufe" name="class_level" type="number" min={1} max={13} inputMode="numeric" hint="Zum Beispiel 7" />
          <Field label="Klasse" name="class_label" maxLength={10} hint="Zum Beispiel 7b" />
        </div>
      )}
      <Field label="E-Mail-Adresse" name="email" type="email" autoComplete="email" required />
      <Field
        label="Passwort"
        name="password"
        type="password"
        autoComplete="new-password"
        required
        minLength={MIN_PASSWORD_LENGTH}
        hint={`Mindestens ${MIN_PASSWORD_LENGTH} Zeichen`}
      />
      <Field label="Passwort wiederholen" name="password_repeat" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD_LENGTH} />
    </>
  );
}
