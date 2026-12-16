"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { requestOrigin } from "@/lib/origin";
import { checkClassLevel, checkEmail, checkName, checkPassword, friendlyError, text } from "@/lib/validation";

export async function signIn(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const email = checkEmail(text(form, "email"));
  if (!email.ok) return fail(email.error);
  const password = text(form, "password");
  if (!password) return fail("Bitte das Passwort eingeben.");

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email: email.value, password });
  if (error) {
    const { data: preRegistered } = await supabase.rpc("pre_registration_check", { p_email: email.value });
    if (preRegistered) return fail("Für diese E-Mail-Adresse wurde noch kein Passwort festgelegt. Tippe unten auf „Konto aktivieren“ und such dir ein Passwort aus.");
    return fail(friendlyError(error.message));
  }
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal && aal.nextLevel === "aal2" && aal.currentLevel !== "aal2") { revalidatePath("/", "layout"); redirect("/anmelden/code"); }
  revalidatePath("/", "layout");
  redirect("/");
}

export async function signOut(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect("/anmelden");
}

/** Gemeinsame Registrierung für Ersteinrichtung (Owner) und Einladung. */
async function register(form: FormData, invitationToken: string | null): Promise<ActionResult> {
  const first = checkName(text(form, "first_name"), "Vorname");
  if (!first.ok) return fail(first.error);
  const last = checkName(text(form, "last_name"), "Nachname");
  if (!last.ok) return fail(last.error);
  const email = checkEmail(text(form, "email"));
  if (!email.ok) return fail(email.error);
  const password = checkPassword(text(form, "password"), text(form, "password_repeat"));
  if (!password.ok) return fail(password.error);
  const classLevel = checkClassLevel(text(form, "class_level"));
  if (!classLevel.ok) return fail(classLevel.error);
  const classLabel = text(form, "class_label").slice(0, 10);

  const supabase = await createClient();
  const origin = await requestOrigin();
  const { data, error } = await supabase.auth.signUp({
    email: email.value,
    password: password.value,
    options: {
      emailRedirectTo: `${origin}/auth/confirm`,
      data: {
        first_name: first.value,
        last_name: last.value,
        class_level: classLevel.value === null ? "" : String(classLevel.value),
        class_label: classLabel,
        ...(invitationToken ? { invitation_token: invitationToken } : {}),
      },
    },
  });
  if (error) return fail(friendlyError(error.message));
  if (data.session) { revalidatePath("/", "layout"); redirect("/"); }
  return ok("Konto angelegt. Bitte bestätige jetzt deine E-Mail-Adresse über den Link, den wir dir geschickt haben.");
}

export async function registerOwner(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const supabase = await createClient();
  const { data: exists } = await supabase.rpc("owner_exists");
  if (exists) return fail("Das System ist bereits eingerichtet. Neue Konten gibt es nur per Einladung.");
  return register(form, null);
}

export async function registerWithInvitation(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const token = text(form, "token");
  if (!/^[0-9a-f]{48}$/.test(token)) return fail("Ungültiger Einladungslink.");
  const supabase = await createClient();
  const { data } = await supabase.rpc("check_invitation", { p_token: token });
  if (!(data as { valid?: boolean } | null)?.valid) return fail("Diese Einladung ist abgelaufen, widerrufen oder schon benutzt.");
  return register(form, token);
}

// ---------------- Vorab freigeschaltete E-Mail aktivieren ----------------

/** Schritt 1: Ist die E-Mail vom Owner/Admin freigeschaltet? Verrät keinen Namen und keine Rolle. */
export async function checkActivationEmail(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const email = checkEmail(text(form, "email"));
  if (!email.ok) return fail(email.error);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("pre_registration_check", { p_email: email.value });
  if (error) return fail(friendlyError(error.message));
  if (!data) return fail("Für diese E-Mail-Adresse gibt es keine Freischaltung, oder sie wurde schon benutzt. Hast du schon ein Konto? Dann melde dich normal an. Sonst wende dich an die AK-Leitung.");
  return ok("Deine E-Mail-Adresse ist freigeschaltet.", { email: email.value });
}

/**
 * Schritt 2: Passwort festlegen. Das Konto wird ohne Bestätigungs-Mail angelegt (nur für vorab
 * freigeschaltete E-Mails); Name, Rolle und Klasse übernimmt die Datenbank aus der Freischaltung.
 * Danach wird die Person direkt angemeldet.
 */
export async function activateAccount(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const email = checkEmail(text(form, "email"));
  if (!email.ok) return fail(email.error);
  const password = checkPassword(text(form, "password"), text(form, "password_repeat"));
  if (!password.ok) return fail(password.error);

  const supabase = await createClient();
  const { error } = await supabase.rpc("activate_pre_registration", { p_email: email.value, p_password: password.value });
  if (error) return fail(friendlyError(error.message));

  const { error: signInError } = await supabase.auth.signInWithPassword({ email: email.value, password: password.value });
  if (signInError) return fail("Dein Konto ist aktiviert. Bitte melde dich jetzt mit deiner E-Mail und deinem neuen Passwort an.");
  revalidatePath("/", "layout");
  redirect("/willkommen");
}
