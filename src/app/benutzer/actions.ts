"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { requestOrigin } from "@/lib/origin";
import { checkClassLevel, checkEmail, checkName, checkUuid, checkYear, friendlyError, text } from "@/lib/validation";

/**
 * Alle Verwaltungsaktionen rufen geprüfte Datenbankfunktionen auf. Die Datenbank
 * kontrolliert die Rechte selbst – diese Schicht prüft nur Eingaben.
 */
async function rpc(fn: string, args: Record<string, unknown>): Promise<string | null> {
  const supabase = await createClient();
  const { error } = await supabase.rpc(fn, args);
  return error ? friendlyError(error.message) : null;
}

function userId(form: FormData) {
  return checkUuid(text(form, "user_id"));
}

export async function updateMember(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = userId(form);
  if (!id.ok) return fail(id.error);
  const first = checkName(text(form, "first_name"), "Vorname");
  if (!first.ok) return fail(first.error);
  const last = checkName(text(form, "last_name"), "Nachname");
  if (!last.ok) return fail(last.error);
  const level = checkClassLevel(text(form, "class_level"));
  if (!level.ok) return fail(level.error);
  const year = checkYear(text(form, "graduation_year"));
  if (!year.ok) return fail(year.error);

  const err = await rpc("admin_update_member", {
    p_user: id.value,
    p_first_name: first.value,
    p_last_name: last.value,
    p_class_level: level.value,
    p_class_label: text(form, "class_label").slice(0, 10),
    p_graduation_year: year.value,
    p_area: text(form, "area").slice(0, 80),
  });
  if (err) return fail(err);
  revalidatePath(`/benutzer/${id.value}`);
  return ok("Gespeichert.");
}

export async function setPersonType(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = userId(form);
  if (!id.ok) return fail(id.error);
  const type = text(form, "person_type");
  if (type !== "schueler" && type !== "lehrer") return fail("Bitte Schüler/in oder Lehrer/in wählen.");
  const err = await rpc("admin_set_person_type", { p_user: id.value, p_type: type });
  if (err) return fail(err);
  revalidatePath(`/benutzer/${id.value}`);
  return ok(type === "lehrer" ? "Gespeichert: Lehrer/in." : "Gespeichert: Schüler/in.");
}

export async function setRole(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = userId(form);
  if (!id.ok) return fail(id.error);
  const role = checkUuid(text(form, "role_id"));
  if (!role.ok) return fail("Bitte eine Rolle wählen.");
  const err = await rpc("admin_set_role", { p_user: id.value, p_role: role.value });
  if (err) return fail(err);
  revalidatePath(`/benutzer/${id.value}`);
  return ok("Rolle geändert.");
}

const STATUS_MESSAGES: Record<string, string> = {
  active: "Konto ist jetzt aktiv.",
  blocked: "Konto wurde gesperrt.",
  alumni: "Mitglied wurde archiviert (ehemalig).",
};

export async function setStatus(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = userId(form);
  if (!id.ok) return fail(id.error);
  const status = text(form, "status");
  if (!(status in STATUS_MESSAGES)) return fail("Ungültiger Status.");
  const err = await rpc("admin_set_status", { p_user: id.value, p_status: status });
  if (err) return fail(err);
  revalidatePath(`/benutzer/${id.value}`);
  return ok(STATUS_MESSAGES[status]);
}

export async function extendMembership(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = userId(form);
  if (!id.ok) return fail(id.error);
  const until = text(form, "until");
  if (until && !/^\d{4}-\d{2}-\d{2}$/.test(until)) return fail("Bitte ein gültiges Datum wählen.");
  const err = await rpc("owner_extend_membership", { p_user: id.value, p_until: until || null });
  if (err) return fail(err);
  revalidatePath(`/benutzer/${id.value}`);
  return ok(until ? "Mitgliedschaft verlängert." : "Verlängerung entfernt.");
}

export async function setOverride(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = userId(form);
  if (!id.ok) return fail(id.error);
  const permission = text(form, "permission");
  if (!/^[a-z]+\.[a-z]+$/.test(permission)) return fail("Bitte ein Recht wählen.");
  const mode = text(form, "mode");
  const granted = mode === "grant" ? true : mode === "deny" ? false : mode === "remove" ? null : undefined;
  if (granted === undefined) return fail("Bitte auswählen, ob das Recht erlaubt, entzogen oder zurückgesetzt wird.");
  const expires = text(form, "expires_at");
  if (expires && !/^\d{4}-\d{2}-\d{2}$/.test(expires)) return fail("Bitte ein gültiges Ablaufdatum wählen.");
  const err = await rpc("set_user_override", {
    p_user: id.value,
    p_permission: permission,
    p_granted: granted,
    p_expires_at: expires ? `${expires}T23:59:59+01:00` : null,
  });
  if (err) return fail(err);
  revalidatePath(`/benutzer/${id.value}`);
  return ok("Individuelles Recht gespeichert.");
}

// ---------------- Rollen ----------------

export async function toggleRolePermission(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const role = checkUuid(text(form, "role_id"));
  if (!role.ok) return fail(role.error);
  const supabase = await createClient();
  const { data: current } = await supabase.from("role_permissions").select("permission_key").eq("role_id", role.value);
  const before = new Set((current ?? []).map((r) => r.permission_key as string));
  const after = new Set(form.getAll("permission").filter((v): v is string => typeof v === "string"));

  for (const key of new Set([...before, ...after])) {
    const enabled = after.has(key);
    if (enabled === before.has(key)) continue;
    const { error } = await supabase.rpc("set_role_permission", { p_role: role.value, p_permission: key, p_enabled: enabled });
    if (error) return fail(friendlyError(error.message));
  }
  revalidatePath("/benutzer/rollen");
  return ok("Rechte der Rolle gespeichert.");
}

export async function createRole(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const name = checkName(text(form, "name"), "Name");
  if (!name.ok) return fail(name.error);
  const key = name.value
    .toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  if (key.length < 2) return fail("Der Name braucht mindestens zwei Buchstaben oder Ziffern.");
  const err = await rpc("create_role", { p_key: key, p_name: name.value, p_description: text(form, "description").slice(0, 200) });
  if (err) return fail(/duplicate|unique/i.test(err) ? "Eine Rolle mit diesem Namen gibt es schon." : err);
  revalidatePath("/benutzer/rollen");
  return ok(`Rolle „${name.value}“ angelegt.`);
}

export async function deleteRole(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const role = checkUuid(text(form, "role_id"));
  if (!role.ok) return fail(role.error);
  const err = await rpc("delete_role", { p_role: role.value });
  if (err) return fail(err);
  revalidatePath("/benutzer/rollen");
  return ok("Rolle gelöscht.");
}

// ---------------- Einladungen ----------------

export async function createInvitation(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const role = checkUuid(text(form, "role_id"));
  if (!role.ok) return fail("Bitte eine Rolle wählen.");
  const rawEmail = text(form, "email");
  let email: string | null = null;
  if (rawEmail) {
    const e = checkEmail(rawEmail);
    if (!e.ok) return fail(e.error);
    email = e.value;
  }
  const days = Number(text(form, "valid_days") || "7");
  if (!Number.isInteger(days) || days < 1 || days > 30) return fail("Gültigkeit: 1 bis 30 Tage.");

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_invitation", {
    p_role: role.value,
    p_email: email,
    p_note: text(form, "note").slice(0, 200),
    p_valid_days: days,
  });
  if (error) return fail(friendlyError(error.message));
  const link = `${await requestOrigin()}/einladung/${data as string}`;
  revalidatePath("/benutzer/einladungen");
  return ok("Einladung erstellt. Der Link wird nur jetzt angezeigt – kopiere ihn oder zeige den QR-Code.", { link });
}

export async function revokeInvitation(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = checkUuid(text(form, "invitation_id"));
  if (!id.ok) return fail(id.error);
  const err = await rpc("revoke_invitation", { p_id: id.value });
  if (err) return fail(err);
  revalidatePath("/benutzer/einladungen");
  return ok("Einladung widerrufen.");
}

/** Zwei-Faktor-Anmeldung einer Person zurücksetzen (z. B. Handy verloren). */
export async function resetMfa(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = checkUuid(text(form, "user_id"));
  if (!id.ok) return fail(id.error);
  if (form.get("confirm") !== "on") return fail("Bitte bestätige das Zurücksetzen.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_reset_mfa", { p_user: id.value });
  if (error) return fail(friendlyError(error.message));
  revalidatePath(`/benutzer/${id.value}`);
  return ok(data ? "Zwei-Faktor-Anmeldung zurückgesetzt und alle Geräte abgemeldet." : "Es war keine Zwei-Faktor-Anmeldung eingerichtet.");
}

// ---------------- E-Mail vorab freischalten ----------------

export async function createPreRegistration(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const email = checkEmail(text(form, "email"));
  if (!email.ok) return fail(email.error);
  const first = checkName(text(form, "first_name"), "Vorname");
  if (!first.ok) return fail(first.error);
  const last = checkName(text(form, "last_name"), "Nachname");
  if (!last.ok) return fail(last.error);
  const role = checkUuid(text(form, "role_id"));
  if (!role.ok) return fail("Bitte eine Rolle wählen.");
  const type = text(form, "person_type");
  if (type !== "schueler" && type !== "lehrer") return fail("Bitte Lehrer oder Schüler wählen.");
  const level = checkClassLevel(text(form, "class_level"));
  if (!level.ok) return fail(level.error);

  const err = await rpc("pre_registration_save", {
    p_email: email.value,
    p_first_name: first.value,
    p_last_name: last.value,
    p_role: role.value,
    p_person_type: type,
    p_class_level: type === "schueler" ? level.value : null,
    p_class_label: type === "schueler" ? text(form, "class_label").slice(0, 10) : "",
  });
  if (err) return fail(err);
  revalidatePath("/benutzer/einladungen");
  return ok(`${email.value} ist freigeschaltet. Die Person öffnet die App, tippt auf „Konto aktivieren“, gibt diese E-Mail ein und sucht sich ein Passwort aus.`);
}

export async function revokePreRegistration(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = checkUuid(text(form, "pre_registration_id"));
  if (!id.ok) return fail(id.error);
  const err = await rpc("pre_registration_revoke", { p_id: id.value });
  if (err) return fail(err);
  revalidatePath("/benutzer/einladungen");
  return ok("Freischaltung widerrufen.");
}
