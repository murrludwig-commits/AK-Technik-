"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { isOrderStatus, isPriority } from "@/lib/orders";
import { berlinLocalToIso } from "@/lib/time";
import { checkUuid, friendlyError, text } from "@/lib/validation";

async function rpc(fn: string, args: Record<string, unknown>, path: string): Promise<string | null> {
  const supabase = await createClient();
  const { error } = await supabase.rpc(fn, args);
  if (error) return friendlyError(error.message);
  revalidatePath(path);
  revalidatePath("/kalender");
  return null;
}

function orderId(form: FormData) {
  return checkUuid(text(form, "order_id"));
}

/** Auftragsfelder lesen und prüfen (Zeiten als deutsche Uhrzeit). */
function orderPayload(form: FormData): { ok: true; value: Record<string, string> } | { ok: false; error: string } {
  const title = text(form, "title");
  if (title.length < 2 || title.length > 120) return { ok: false, error: "Der Titel braucht 2 bis 120 Zeichen." };
  const starts = berlinLocalToIso(text(form, "starts_at"));
  const ends = berlinLocalToIso(text(form, "ends_at"));
  if (!starts || !ends) return { ok: false, error: "Bitte Beginn und Ende der Veranstaltung angeben." };
  if (ends <= starts) return { ok: false, error: "Das Ende muss nach dem Beginn liegen." };
  const setupRaw = text(form, "setup_from");
  const teardownRaw = text(form, "teardown_until");
  const setup = setupRaw ? berlinLocalToIso(setupRaw) : "";
  const teardown = teardownRaw ? berlinLocalToIso(teardownRaw) : "";
  if (setup === null || teardown === null) return { ok: false, error: "Ungültige Auf-/Abbauzeit." };
  if (setup && setup > starts) return { ok: false, error: "Der Aufbau muss vor Beginn der Veranstaltung liegen." };
  if (teardown && teardown < ends) return { ok: false, error: "Der Abbau muss nach dem Ende der Veranstaltung liegen." };
  for (const key of ["type_id", "lead_id"]) {
    const v = text(form, key);
    if (v && !checkUuid(v).ok) return { ok: false, error: "Ungültige Auswahl." };
  }
  const priority = text(form, "priority") || "mittel";
  if (!isPriority(priority)) return { ok: false, error: "Ungültige Priorität." };
  const long = (k: string, max: number) => text(form, k).slice(0, max);
  return {
    ok: true,
    value: {
      title, starts_at: starts, ends_at: ends, setup_from: setup, teardown_until: teardown,
      type_id: text(form, "type_id"), lead_id: text(form, "lead_id"), priority,
      location: long("location", 120), client: long("client", 120),
      description: long("description", 4000), requirements: long("requirements", 4000), setup_plan: long("setup_plan", 4000),
    },
  };
}

export async function saveOrder(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const idRaw = text(form, "order_id");
  if (idRaw && !checkUuid(idRaw).ok) return fail("Ungültiger Auftrag.");
  const payload = orderPayload(form);
  if (!payload.ok) return fail(payload.error);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_order", { p_id: idRaw || null, p: payload.value });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/auftraege");
  revalidatePath("/kalender");
  redirect(`/auftraege/${data as string}${idRaw ? "?ok=gespeichert" : "?ok=angelegt"}`);
}

export async function setStatus(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = orderId(form);
  if (!id.ok) return fail(id.error);
  const status = text(form, "status");
  if (!isOrderStatus(status)) return fail("Ungültiger Status.");
  const err = await rpc("set_order_status", { p_order: id.value, p_status: status }, `/auftraege/${id.value}`);
  if (err) return fail(err);
  redirect(`/auftraege/${id.value}?ok=status`);
}

export async function addMember(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = orderId(form);
  if (!id.ok) return fail(id.error);
  const user = checkUuid(text(form, "user_id"));
  if (!user.ok) return fail("Bitte eine Person wählen.");
  const err = await rpc("set_order_member", { p_order: id.value, p_user: user.value, p_task: text(form, "task").slice(0, 80), p_remove: false }, `/auftraege/${id.value}`);
  return err ? fail(err) : ok("Zum Team hinzugefügt.");
}

export async function removeMember(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = orderId(form);
  if (!id.ok) return fail(id.error);
  const user = checkUuid(text(form, "user_id"));
  if (!user.ok) return fail(user.error);
  const err = await rpc("set_order_member", { p_order: id.value, p_user: user.value, p_task: null, p_remove: true }, `/auftraege/${id.value}`);
  if (err) return fail(err);
  redirect(`/auftraege/${id.value}?ok=team`);
}

export async function reserveItem(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = orderId(form);
  if (!id.ok) return fail(id.error);
  const item = checkUuid(text(form, "item_id"));
  if (!item.ok) return fail("Bitte ein Gerät wählen.");
  const qty = Number(text(form, "quantity") || "1");
  if (!Number.isInteger(qty) || qty < 1) return fail("Bitte eine gültige Menge eingeben.");
  const err = await rpc("reserve_for_order", { p_order: id.value, p_item: item.value, p_quantity: qty }, `/auftraege/${id.value}`);
  return err ? fail(err) : ok("Gerät reserviert.");
}

export async function releaseItem(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = orderId(form);
  if (!id.ok) return fail(id.error);
  const res = checkUuid(text(form, "reservation_id"));
  if (!res.ok) return fail(res.error);
  const err = await rpc("release_order_item", { p_res: res.value }, `/auftraege/${id.value}`);
  if (err) return fail(err);
  redirect(`/auftraege/${id.value}?ok=freigegeben`);
}

export async function addChecklistItem(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = orderId(form);
  if (!id.ok) return fail(id.error);
  const t = text(form, "text");
  if (!t || t.length > 200) return fail("Bitte einen Punkt mit höchstens 200 Zeichen eingeben.");
  const err = await rpc("checklist_add", { p_order: id.value, p_text: t }, `/auftraege/${id.value}`);
  return err ? fail(err) : ok("Punkt hinzugefügt.");
}

export async function toggleChecklistItem(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = orderId(form);
  if (!id.ok) return fail(id.error);
  const item = checkUuid(text(form, "item_id"));
  if (!item.ok) return fail(item.error);
  const err = await rpc("checklist_toggle", { p_id: item.value, p_done: text(form, "done") === "1" }, `/auftraege/${id.value}`);
  return err ? fail(err) : ok("");
}

export async function removeChecklistItem(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = orderId(form);
  if (!id.ok) return fail(id.error);
  const item = checkUuid(text(form, "item_id"));
  if (!item.ok) return fail(item.error);
  const err = await rpc("checklist_remove", { p_id: item.value }, `/auftraege/${id.value}`);
  return err ? fail(err) : ok("");
}

export async function saveReport(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = orderId(form);
  if (!id.ok) return fail(id.error);
  const hours: Record<string, string> = {};
  for (const [key, value] of form.entries()) {
    if (!key.startsWith("hours_") || typeof value !== "string") continue;
    const uid = key.slice(6);
    const v = value.trim().replace(",", ".");
    if (!checkUuid(uid).ok) continue;
    if (v && !/^\d{1,3}(\.\d{1,2})?$/.test(v)) return fail("Arbeitszeiten bitte als Stunden, z. B. 3,5.");
    hours[uid] = v;
  }
  const err = await rpc("save_order_report", {
    p_order: id.value, p_report: text(form, "report").slice(0, 8000), p_problems: text(form, "problems").slice(0, 4000), p_hours: hours,
  }, `/auftraege/${id.value}`);
  return err ? fail(err) : ok("Abschlussbericht gespeichert.");
}

export async function duplicateOrder(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = orderId(form);
  if (!id.ok) return fail(id.error);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("duplicate_order", { p_order: id.value });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/auftraege");
  redirect(`/auftraege/${data as string}?ok=kopiert`);
}

export async function createOrderType(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const name = text(form, "name");
  if (name.length < 2 || name.length > 60) return fail("Der Name braucht 2 bis 60 Zeichen.");
  const err = await rpc("save_order_type", { p_name: name }, "/auftraege");
  if (err) return fail(/duplicate|unique/i.test(err) ? "Diese Auftragsart gibt es schon." : err);
  return ok(`Auftragsart „${name}“ angelegt.`);
}

// ---------------- Packliste ----------------

/** Einpacken oder Zurückbringen abhaken (bzw. zurücknehmen). */
export async function packMark(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = orderId(form);
  if (!id.ok) return fail(id.error);
  const res = checkUuid(text(form, "reservation_id"));
  if (!res.ok) return fail(res.error);
  const step = text(form, "step");
  if (step !== "gepackt" && step !== "zurueck") return fail("Ungültiger Schritt.");
  const err = await rpc("packlist_mark", { p_res: res.value, p_step: step, p_done: text(form, "done") === "1" }, `/auftraege/${id.value}`);
  return err ? fail(err) : ok("");
}

/** Geräte einer Auftragsvorlage in die Packliste übernehmen. */
export async function packFromTemplate(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = orderId(form);
  if (!id.ok) return fail(id.error);
  const tpl = checkUuid(text(form, "template_id"));
  if (!tpl.ok) return fail("Bitte eine Vorlage wählen.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("packlist_from_template", { p_order: id.value, p_template: tpl.value });
  if (error) return fail(friendlyError(error.message));
  revalidatePath(`/auftraege/${id.value}`);
  revalidatePath("/kalender");
  const r = data as { added: number; skipped: number; notes: string[] };
  const parts = [`${r.added} ${r.added === 1 ? "Gerät" : "Geräte"} übernommen`];
  if (r.skipped) parts.push(`${r.skipped} schon auf der Liste`);
  if (r.notes.length) return fail(`${parts.join(", ")}. Nicht reserviert: ${r.notes.join("; ")}`);
  return ok(`${parts.join(", ")}.`);
}

export interface PackScanResult { ok: boolean; text: string; step?: string; already?: boolean }

/** Gescannten Code auf der Packliste abhaken (aus dem Scanner aufgerufen). */
export async function packScan(order: string, code: string, step: string): Promise<PackScanResult> {
  const id = checkUuid(order);
  if (!id.ok) return { ok: false, text: "Ungültiger Auftrag." };
  const clean = code.trim().slice(0, 64);
  if (!/^[A-Za-z0-9-]+$/.test(clean)) return { ok: false, text: "Dieser Code gehört zu keinem Gerät." };
  if (!["auto", "gepackt", "zurueck"].includes(step)) return { ok: false, text: "Ungültiger Schritt." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("packlist_scan", { p_order: id.value, p_code: clean, p_step: step });
  if (error) return { ok: false, text: friendlyError(error.message) };
  revalidatePath(`/auftraege/${id.value}`);
  return data as PackScanResult;
}
