/** Eingabeprüfungen für Formulare. Die Datenbank prüft zusätzlich selbst. */

export const MIN_PASSWORD_LENGTH = 10;

export type Check<T> = { ok: true; value: T } | { ok: false; error: string };

export function text(form: FormData, key: string): string {
  const v = form.get(key);
  return typeof v === "string" ? v.trim() : "";
}

export function checkName(value: string, label: string): Check<string> {
  if (value.length < 1) return { ok: false, error: `${label} fehlt.` };
  if (value.length > 60) return { ok: false, error: `${label} ist zu lang (max. 60 Zeichen).` };
  return { ok: true, value };
}

export function checkEmail(value: string): Check<string> {
  const v = value.toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) || v.length > 254) return { ok: false, error: "Bitte eine gültige E-Mail-Adresse eingeben." };
  return { ok: true, value: v };
}

export function checkPassword(value: string, repeat?: string): Check<string> {
  if (value.length < MIN_PASSWORD_LENGTH) return { ok: false, error: `Das Passwort braucht mindestens ${MIN_PASSWORD_LENGTH} Zeichen.` };
  if (value.length > 72) return { ok: false, error: "Das Passwort ist zu lang (max. 72 Zeichen)." };
  if (repeat !== undefined && value !== repeat) return { ok: false, error: "Die Passwörter stimmen nicht überein." };
  return { ok: true, value };
}

/** Klassenstufe 5–9 (AK Technik endet mit Klasse 9); leer = keine Angabe. */
export function checkClassLevel(value: string): Check<number | null> {
  if (value === "") return { ok: true, value: null };
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 13) return { ok: false, error: "Klassenstufe muss eine Zahl zwischen 1 und 13 sein." };
  return { ok: true, value: n };
}

export function checkYear(value: string): Check<number | null> {
  if (value === "") return { ok: true, value: null };
  const n = Number(value);
  if (!Number.isInteger(n) || n < 2000 || n > 2100) return { ok: false, error: "Bitte ein gültiges Jahr eingeben." };
  return { ok: true, value: n };
}

export function checkUuid(value: string): Check<string> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) return { ok: false, error: "Ungültige Kennung." };
  return { ok: true, value };
}

/** Abschlussjahr wie in der Datenbank: Sommer, in dem die 9. Klasse endet (Schuljahr ab 1. August). */
export function defaultGraduationYear(classLevel: number | null, ref: Date = new Date()): number | null {
  if (classLevel === null) return null;
  const schoolYearEnd = ref.getFullYear() + (ref.getMonth() >= 7 ? 1 : 0);
  return schoolYearEnd + Math.max(9 - classLevel, 0);
}

/** Supabase-Fehler in eine verständliche deutsche Meldung übersetzen. */
export function friendlyError(message: string | undefined | null): string {
  if (!message) return "Unbekannter Fehler.";
  if (/Invalid login credentials/i.test(message)) return "E-Mail oder Passwort ist falsch.";
  if (/Email not confirmed/i.test(message)) return "Bitte bestätige zuerst deine E-Mail-Adresse (Link in der E-Mail).";
  if (/User already registered/i.test(message)) return "Für diese E-Mail-Adresse gibt es bereits ein Konto.";
  if (/rate limit/i.test(message)) return "Zu viele Versuche. Bitte warte kurz und versuche es erneut.";
  if (/Password should/i.test(message)) return "Das Passwort erfüllt die Anforderungen nicht.";
  if (/permission denied|Keine Berechtigung/i.test(message)) return "Dafür fehlt dir die Berechtigung.";
  return message;
}
