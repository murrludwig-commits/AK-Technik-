"use server";

import { revalidatePath } from "next/cache";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";
import { checkUuid, friendlyError, text } from "@/lib/validation";

export async function markAllRead(): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("notifications_mark_read", { p_id: null });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/benachrichtigungen");
  return ok("Alle als gelesen markiert.");
}

/** Beim Öffnen einer Benachrichtigung: als gelesen markieren. */
export async function markOneRead(id: string): Promise<void> {
  if (!checkUuid(id).ok) return;
  const supabase = await createClient();
  await supabase.rpc("notifications_mark_read", { p_id: id });
}

export async function saveSettings(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const supabase = await createClient();
  const { data: kinds, error: e1 } = await supabase.from("notification_kinds").select("key");
  if (e1) return fail(friendlyError(e1.message));
  for (const k of kinds ?? []) {
    const { error } = await supabase.rpc("notification_setting", { p_kind: k.key, p_enabled: form.get(`kind_${k.key}`) === "on" });
    if (error) return fail(friendlyError(error.message));
  }
  revalidatePath("/benachrichtigungen");
  return ok("Einstellungen gespeichert.");
}

export async function sendSystemMessage(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const title = text(form, "title");
  const body = text(form, "body");
  if (title.length < 2 || title.length > 120) return fail("Der Titel braucht 2 bis 120 Zeichen.");
  if (body.length > 500) return fail("Der Text darf höchstens 500 Zeichen haben.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("send_system_message", { p_title: title, p_body: body });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/benachrichtigungen");
  return ok(`Mitteilung an ${data as number} ${(data as number) === 1 ? "Person" : "Personen"} gesendet.`);
}
