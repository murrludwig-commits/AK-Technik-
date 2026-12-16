"use server";

import { revalidatePath } from "next/cache";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";
import { friendlyError, text } from "@/lib/validation";

/** Alle Einwilligungen eines Formulars speichern (Häkchen gesetzt = erteilt). */
export async function saveConsents(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const kinds = form.getAll("kind").map(String).filter((k) => /^[a-z0-9_]{2,40}$/.test(k));
  const supabase = await createClient();
  for (const kind of kinds) {
    const { error } = await supabase.rpc("set_consent", { p_kind: kind, p_granted: form.get(`c_${kind}`) === "on" });
    if (error) return fail(friendlyError(error.message));
  }
  revalidatePath("/profil/datenschutz");
  return ok("Einwilligungen gespeichert.");
}

export async function requestDeletion(_p: ActionResult, form: FormData): Promise<ActionResult> {
  if (form.get("confirm") !== "on") return fail("Bitte bestätige, dass du die Löschung wirklich beantragen möchtest.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("request_deletion", { p_reason: text(form, "reason").slice(0, 500) });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/profil/datenschutz");
  return ok("Dein Löschantrag wurde gestellt. Owner bzw. Admins werden benachrichtigt.");
}

export async function withdrawDeletion(): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("withdraw_deletion");
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/profil/datenschutz");
  return ok("Löschantrag zurückgezogen.");
}
