"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { checkPassword, friendlyError, text } from "@/lib/validation";

export async function updateOwnProfile(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const phone = text(form, "phone");
  if (phone && !/^[+0-9 ()/-]{3,40}$/.test(phone)) return fail("Bitte eine gültige Telefonnummer eingeben.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_own_profile", { p_phone: phone, p_phone_visible: form.get("phone_visible") === "on" });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/profil");
  return ok("Gespeichert.");
}

export async function changePassword(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const password = checkPassword(text(form, "password"), text(form, "password_repeat"));
  if (!password.ok) return fail(password.error);
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: password.value });
  if (error) return fail(friendlyError(error.message));
  return ok("Passwort geändert.");
}

/** Eigenes Gerät abmelden (z. B. verlorenes Handy) oder alle anderen Geräte. */
export async function signOutMyDevice(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const all = form.get("all") === "true";
  const id = text(form, "session");
  if (!all && !/^[0-9a-f-]{36}$/.test(id)) return fail("Unbekanntes Gerät.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("sign_out_my_session", { p_session: all ? null : id, p_all_others: all });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/profil");
  return ok(all ? `${data ?? 0} andere(s) Gerät(e) abgemeldet.` : "Gerät abgemeldet. Es muss sich neu anmelden (spätestens nach einer Stunde wirksam).");
}
