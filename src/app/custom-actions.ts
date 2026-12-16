"use server";

import { revalidatePath } from "next/cache";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";
import { checkUuid, friendlyError, text } from "@/lib/validation";

const PATH: Record<string, string> = { item: "/inventar/", order: "/auftraege/", task: "/aufgaben/" };

/** Werte der eigenen Felder eines Geräts, Auftrags oder einer Aufgabe speichern (Prüfung in der Datenbank). */
export async function saveCustomValues(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const entity = text(form, "entity");
  const id = checkUuid(text(form, "id"));
  if (!PATH[entity] || !id.ok) return fail("Ungültiger Eintrag.");
  const values: Record<string, string> = {};
  for (const [k, v] of form.entries()) {
    const m = /^cf_([0-9a-f-]{36})$/.exec(k);
    if (m && typeof v === "string") values[m[1]] = v;
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_custom_values", { p_entity: entity, p_id: id.value, p_values: values });
  if (error) return fail(friendlyError(error.message));
  revalidatePath(PATH[entity] + id.value);
  return ok("Zusatzfelder gespeichert.");
}

/** Eigenen Zusatzstatus setzen oder entfernen. */
export async function saveCustomStatus(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const entity = text(form, "entity");
  const id = checkUuid(text(form, "id"));
  const custom = text(form, "custom");
  if ((entity !== "order" && entity !== "task") || !id.ok) return fail("Ungültiger Eintrag.");
  if (custom && !/^[0-9a-f-]{36}$/.test(custom)) return fail("Ungültiger Status.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_custom_status", { p_entity: entity, p_id: id.value, p_custom: custom || null });
  if (error) return fail(friendlyError(error.message));
  revalidatePath(PATH[entity] + id.value);
  return ok(custom ? "Status gesetzt." : "Zusatzstatus entfernt.");
}
