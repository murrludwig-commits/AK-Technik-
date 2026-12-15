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
