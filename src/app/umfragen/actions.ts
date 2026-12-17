"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";
import { berlinLocalToIso } from "@/lib/time";
import { checkUuid, friendlyError, text } from "@/lib/validation";

/** Neue Umfrage aus dem Formular (Antworten als poll_option_*, Termine als poll_time_*). */
export async function createPoll(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const title = text(form, "title");
  if (title.length < 3 || title.length > 120) return fail("Der Titel braucht 3 bis 120 Zeichen.");
  const kind = text(form, "kind") === "termin" ? "termin" : "abstimmung";
  const options: { label: string; starts_at?: string }[] = [];
  for (let i = 0; i < 20; i++) {
    const label = text(form, `option_${i}`);
    const time = text(form, `time_${i}`);
    if (kind === "termin") {
      if (!time) continue;
      const iso = berlinLocalToIso(time);
      if (!iso) return fail("Ungültiges Datum bei einem Terminvorschlag.");
      const auto = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }).format(new Date(iso));
      options.push({ label: (label || auto).slice(0, 120), starts_at: iso });
    } else if (label) {
      options.push({ label: label.slice(0, 120) });
    }
  }
  if (options.length < 2) return fail(kind === "termin" ? "Bitte mindestens zwei Terminvorschläge eintragen." : "Bitte mindestens zwei Antworten eintragen.");
  const closesRaw = text(form, "closes_at");
  const closes = closesRaw ? berlinLocalToIso(closesRaw) : "";
  if (closes === null) return fail("Ungültige Frist.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("poll_create", {
    p: {
      title, kind, description: text(form, "description").slice(0, 1000),
      anonymous: form.get("anonymous") === "on", multiple: form.get("multiple") === "on",
      closes_at: closes, options,
    },
  });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/umfragen");
  redirect(`/umfragen/${data as string}`);
}

export async function votePoll(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = checkUuid(text(form, "poll_id"));
  if (!id.ok) return fail(id.error);
  const options = form.getAll("option").map(String).filter((x) => checkUuid(x).ok);
  if (!options.length) return fail("Bitte mindestens eine Antwort wählen.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("poll_vote", { p_poll: id.value, p_options: options });
  if (error) return fail(friendlyError(error.message));
  revalidatePath(`/umfragen/${id.value}`);
  revalidatePath("/umfragen");
  return ok("Danke, deine Stimme ist gespeichert.");
}

export async function closePoll(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = checkUuid(text(form, "poll_id"));
  if (!id.ok) return fail(id.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("poll_close", { p_poll: id.value });
  if (error) return fail(friendlyError(error.message));
  revalidatePath(`/umfragen/${id.value}`);
  revalidatePath("/umfragen");
  return ok("Umfrage beendet.");
}

export async function deletePoll(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = checkUuid(text(form, "poll_id"));
  if (!id.ok) return fail(id.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("poll_delete", { p_poll: id.value });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/umfragen");
  redirect("/umfragen");
}
