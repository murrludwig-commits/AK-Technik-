"use client";

import { useActionState } from "react";
import { activateAccount, checkActivationEmail } from "@/app/auth-actions";
import { Field } from "@/components/form/Field";
import { IDLE } from "@/lib/action-result";
import { MIN_PASSWORD_LENGTH } from "@/lib/validation";

/**
 * Zwei Schritte: 1. E-Mail eingeben (wird geprüft), 2. Passwort aussuchen.
 * Danach ist die Person sofort angemeldet – ohne Bestätigungs-Mail (nur für vorab freigeschaltete E-Mails).
 */
export function Activation() {
  const [checked, checkAction, checking] = useActionState(checkActivationEmail, IDLE);
  const [done, activateAction, activating] = useActionState(activateAccount, IDLE);
  const email = checked.status === "ok" ? checked.data?.email : undefined;

  if (done.status === "ok") {
    return <p role="status" className="notice notice--ok">{done.message}</p>;
  }

  if (!email) {
    return (
      <form action={checkAction} className="form" aria-busy={checking}>
        <p className="text-soft" style={{ margin: 0 }}>
          Gib die E-Mail-Adresse ein, die die AK-Leitung für dich hinterlegt hat.
        </p>
        <Field label="E-Mail-Adresse" name="email" type="email" autoComplete="email" required />
        <div className="form__actions">
          <button type="submit" className="btn btn--primary" disabled={checking}>{checking ? "Wird geprüft …" : "Weiter"}</button>
        </div>
        {checked.status === "error" && <p role="alert" className="notice notice--error">{checked.message}</p>}
      </form>
    );
  }

  return (
    <form action={activateAction} className="form" aria-busy={activating}>
      <p role="status" className="notice notice--info">
        <strong>{checked.message}</strong> Bitte such dir jetzt noch ein Passwort aus.
      </p>
      <input type="hidden" name="email" value={email} />
      <p className="text-soft" style={{ margin: 0 }}>E-Mail: <strong>{email}</strong></p>
      <Field label="Neues Passwort" name="password" type="password" autoComplete="new-password" required
        minLength={MIN_PASSWORD_LENGTH} hint={`Mindestens ${MIN_PASSWORD_LENGTH} Zeichen`} />
      <Field label="Passwort wiederholen" name="password_repeat" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD_LENGTH} />
      <div className="form__actions">
        <button type="submit" className="btn btn--primary" disabled={activating}>{activating ? "Wird aktiviert …" : "Konto aktivieren"}</button>
      </div>
      {done.status === "error" && <p role="alert" className="notice notice--error">{done.message}</p>}
    </form>
  );
}
