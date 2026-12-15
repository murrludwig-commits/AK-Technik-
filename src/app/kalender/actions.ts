"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fail, type ActionResult } from "@/lib/action-result";
import { EVENT_KINDS, isCalendarKey } from "@/lib/calendar";
import { addDays, berlinLocalToIso } from "@/lib/time";
import { checkUuid, friendlyError, text } from "@/lib/validation";

export async function saveEvent(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const idRaw = text(form, "event_id");
  if (idRaw && !checkUuid(idRaw).ok) return fail("Ungültiger Termin.");
  const title = text(form, "title");
  if (!title || title.length > 120) return fail("Bitte einen Titel (max. 120 Zeichen) eingeben.");
  const calendar = text(form, "calendar_key");
  if (!isCalendarKey(calendar)) return fail("Bitte einen Kalender wählen.");
  const kind = text(form, "kind") || "eigener";
  if (!EVENT_KINDS.some((k) => k.key === kind) || kind === "auftrag") return fail("Ungültige Terminart.");
  const allDay = form.get("all_day") === "on";

  let starts: string | null;
  let ends: string | null;
  if (allDay) {
    const from = text(form, "date_from");
    const to = text(form, "date_to") || from;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return fail("Bitte die Tage angeben.");
    starts = berlinLocalToIso(`${from}T00:00`);
    ends = berlinLocalToIso(`${addDays(to, 1)}T00:00`);
  } else {
    starts = berlinLocalToIso(text(form, "starts_at"));
    ends = berlinLocalToIso(text(form, "ends_at"));
  }
  if (!starts || !ends) return fail("Bitte Beginn und Ende angeben.");
  if (ends < starts) return fail("Das Ende muss nach dem Beginn liegen.");

  const attendees = form.getAll("attendees").filter((v): v is string => typeof v === "string" && checkUuid(v).ok);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_event", {
    p_id: idRaw || null,
    p: {
      calendar_key: calendar, title, kind, all_day: allDay, starts_at: starts, ends_at: ends,
      location: text(form, "location").slice(0, 120), description: text(form, "description").slice(0, 4000),
    },
    p_attendees: attendees,
  });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/kalender");
  redirect(`/kalender/${data as string}?ok=gespeichert`);
}

export async function deleteEvent(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = checkUuid(text(form, "event_id"));
  if (!id.ok) return fail(id.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_event", { p_id: id.value });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/kalender");
  redirect("/kalender?ok=geloescht");
}

export async function respondEvent(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = checkUuid(text(form, "event_id"));
  if (!id.ok) return fail(id.error);
  const response = text(form, "response");
  if (response !== "zugesagt" && response !== "abgesagt") return fail("Ungültige Antwort.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("respond_event", { p_event: id.value, p_response: response });
  if (error) return fail(friendlyError(error.message));
  revalidatePath(`/kalender/${id.value}`);
  redirect(`/kalender/${id.value}?ok=${response}`);
}
