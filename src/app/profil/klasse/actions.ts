"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { checkClassLevel, friendlyError, text } from "@/lib/validation";

export async function saveMyClass(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const type = text(form, "person_type");
  if (type !== "schueler" && type !== "lehrer") return fail("Bitte Schüler/in oder Lehrer/in wählen.");
  const level = checkClassLevel(text(form, "class_level"));
  if (!level.ok) return fail(level.error);
  if (type === "schueler" && level.value === null) return fail("Bitte deine Klassenstufe eintragen.");

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_my_class", {
    p_type: type,
    p_level: type === "schueler" ? level.value : null,
    p_label: type === "schueler" ? text(form, "class_label").slice(0, 10) : "",
  });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/", "layout");
  redirect("/");
}

/** Klasse später ändern (nicht niedriger; Schüler → Lehrer nur über die AK-Leitung – prüft die Datenbank). */
export async function changeMyClass(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const type = text(form, "person_type");
  if (type !== "schueler" && type !== "lehrer") return fail("Bitte Schüler/in oder Lehrer/in wählen.");
  const level = checkClassLevel(text(form, "class_level"));
  if (!level.ok) return fail(level.error);
  if (type === "schueler" && level.value === null) return fail("Bitte deine Klassenstufe eintragen.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("change_my_class", {
    p_type: type,
    p_level: type === "schueler" ? level.value : null,
    p_label: type === "schueler" ? text(form, "class_label").slice(0, 10) : "",
  });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/", "layout");
  return ok("Gespeichert. Deine Klasse ist geändert.");
}
