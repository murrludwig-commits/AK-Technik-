"use server";

import { revalidatePath } from "next/cache";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";
import { berlinLocalToIso } from "@/lib/time";
import { checkUuid, friendlyError, text } from "@/lib/validation";

const OFFSETS: Record<string, number> = { "10080": 10080, "2880": 2880, "1440": 1440, "180": 180, "60": 60, "30": 30, "15": 15 };

export async function saveReminder(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const idRaw = text(form, "reminder_id");
  if (idRaw && !checkUuid(idRaw).ok) return fail("Ungültige Erinnerung.");
  const ref = text(form, "ref"); // „o:<uuid>“ oder „e:<uuid>“ oder leer
  const p: Record<string, unknown> = { title: text(form, "title"), note: text(form, "note").slice(0, 300), audience: text(form, "audience") || undefined };
  if (ref) {
    const m = /^([oe]):([0-9a-f-]{36})$/.exec(ref);
    if (!m) return fail("Ungültige Auswahl.");
    p[m[1] === "o" ? "order_id" : "event_id"] = m[2];
  }
  const offset = text(form, "offset");
  if (offset && offset !== "frei") {
    if (!OFFSETS[offset]) return fail("Ungültiger Zeitpunkt.");
    p.offset_minutes = OFFSETS[offset];
  } else {
    const at = berlinLocalToIso(text(form, "remind_at"));
    if (!at) return fail("Bitte Datum und Uhrzeit angeben.");
    p.remind_at = at;
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_reminder", { p_id: idRaw || null, p });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/erinnerungen");
  return ok(idRaw ? "Erinnerung geändert." : "Erinnerung angelegt.");
}

export async function deleteReminder(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = checkUuid(text(form, "reminder_id"));
  if (!id.ok) return fail(id.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_reminder", { p_id: id.value });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/erinnerungen");
  return ok("Erinnerung gelöscht.");
}
