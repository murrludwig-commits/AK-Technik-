"use server";

import { revalidatePath } from "next/cache";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";
import { checkUuid, friendlyError, text } from "@/lib/validation";

export async function setMode(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const mode = text(form, "mode");
  if (mode !== "maintenance" && mode !== "emergency") return fail("Unbekannter Modus.");
  const on = form.get("on") === "true";
  if (on && mode === "emergency" && form.get("confirm") !== "on") return fail("Bitte bestätige den Notfallmodus.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_system_mode", { p_mode: mode, p_on: on, p_message: text(form, "message").slice(0, 500) });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/", "layout");
  const name = mode === "maintenance" ? "Wartungsmodus" : "Notfallmodus";
  if (!on) return ok(`${name} ausgeschaltet. Alle können die App wieder nutzen.`);
  return ok(mode === "emergency" ? `Notfallmodus eingeschaltet. ${data ?? 0} Sitzung(en) von Mitgliedern wurden beendet.` : "Wartungsmodus eingeschaltet. Nur Owner und Admins können die App nutzen.");
}

export async function setFeature(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const key = text(form, "key");
  const on = form.get("on") === "true";
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_feature", { p_key: key, p_enabled: on });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/", "layout");
  return ok(on ? "Funktion eingeschaltet." : "Funktion abgeschaltet.");
}

export async function signOutUser(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = checkUuid(text(form, "user"));
  if (!id.ok) return fail(id.error);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("sign_out_user", { p_user: id.value });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/system/sicherheit");
  return ok(`${data ?? 0} Sitzung(en) beendet. Die Person muss sich neu anmelden (spätestens nach einer Stunde wirksam).`);
}
