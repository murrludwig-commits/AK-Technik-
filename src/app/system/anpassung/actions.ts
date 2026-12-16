"use server";

import { revalidatePath } from "next/cache";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";
import { friendlyError, text } from "@/lib/validation";

const ENTITIES = ["item", "order", "task"];
const KINDS = ["text", "zahl", "datum", "janein", "auswahl"];

export async function saveField(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = text(form, "id") || null;
  const entity = text(form, "entity");
  const kind = text(form, "kind") || "text";
  const label = text(form, "label");
  if (!id && (!ENTITIES.includes(entity) || !KINDS.includes(kind))) return fail("Bitte Bereich und Art wählen.");
  if (label.length < 2 || label.length > 60) return fail("Der Name braucht 2 bis 60 Zeichen.");
  const options = text(form, "options").split(/[\n,;]+/).map((o) => o.trim()).filter(Boolean);
  if (kind === "auswahl" && !id && options.length < 2) return fail("Eine Auswahl braucht mindestens zwei Möglichkeiten.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("custom_field_save", {
    p_id: id, p_entity: entity, p_label: label, p_kind: kind, p_options: options, p_hint: text(form, "hint"),
    p_active: form.get("active") === null ? true : form.get("active") === "on",
  });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/system/anpassung");
  return ok(id ? "Feld gespeichert." : "Feld angelegt.");
}

export async function saveStatusNames(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const entity = text(form, "entity");
  if (entity !== "order" && entity !== "task") return fail("Ungültiger Bereich.");
  const supabase = await createClient();
  for (const status of form.getAll("status").map(String)) {
    const label = text(form, `name_${status}`);
    if (label && (label.length < 2 || label.length > 40)) return fail("Statusnamen brauchen 2 bis 40 Zeichen.");
    const { error } = await supabase.rpc("status_override_save", { p_entity: entity, p_status: status, p_label: label });
    if (error) return fail(friendlyError(error.message));
  }
  revalidatePath("/", "layout");
  return ok("Statusnamen gespeichert.");
}

export async function saveCustomStatusDef(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = text(form, "id") || null;
  const entity = text(form, "entity");
  const label = text(form, "label");
  if (label.length < 2 || label.length > 40) return fail("Der Name braucht 2 bis 40 Zeichen.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("custom_status_save", {
    p_id: id, p_entity: entity, p_label: label, p_base: text(form, "base"),
    p_active: form.get("active") === null ? true : form.get("active") === "on",
  });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/", "layout");
  return ok(id ? "Status gespeichert." : "Status angelegt.");
}
