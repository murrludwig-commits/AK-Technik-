"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { isPriority } from "@/lib/orders";
import { RECURRENCE, isTaskStatus } from "@/lib/tasks";
import { berlinLocalToIso } from "@/lib/time";
import { checkUuid, friendlyError, text } from "@/lib/validation";

async function rpc(fn: string, args: Record<string, unknown>, path: string): Promise<string | null> {
  const supabase = await createClient();
  const { error } = await supabase.rpc(fn, args);
  if (error) return friendlyError(error.message);
  revalidatePath(path);
  revalidatePath("/aufgaben");
  return null;
}

function taskId(form: FormData) {
  return checkUuid(text(form, "task_id"));
}

export async function saveTask(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const idRaw = text(form, "task_id");
  if (idRaw && !checkUuid(idRaw).ok) return fail("Ungültige Aufgabe.");
  const title = text(form, "title");
  if (title.length < 2 || title.length > 120) return fail("Der Titel braucht 2 bis 120 Zeichen.");
  for (const k of ["type_id", "order_id", "team_id", "responsible_id"]) {
    const v = text(form, k);
    if (v && !checkUuid(v).ok) return fail("Ungültige Auswahl.");
  }
  const dueRaw = text(form, "due_at");
  const due = dueRaw ? berlinLocalToIso(dueRaw) : "";
  if (due === null) return fail("Ungültige Frist.");
  const priority = text(form, "priority") || "mittel";
  if (!isPriority(priority)) return fail("Ungültige Priorität.");
  const recurrence = text(form, "recurrence") || "keine";
  if (!RECURRENCE.some((r) => r.key === recurrence)) return fail("Ungültige Wiederholung.");
  if (recurrence !== "keine" && !due) return fail("Wiederkehrende Aufgaben brauchen eine Frist.");
  const maxRaw = text(form, "max_volunteers");
  if (maxRaw && !/^\d{1,2}$/.test(maxRaw)) return fail("Höchstzahl: 1 bis 50.");
  const assignees = form.getAll("assignees").filter((v): v is string => typeof v === "string" && checkUuid(v).ok);

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_task", {
    p_id: idRaw || null,
    p: {
      title, description: text(form, "description").slice(0, 4000), type_id: text(form, "type_id"), priority, due_at: due,
      order_id: text(form, "order_id"), team_id: text(form, "team_id"), responsible_id: text(form, "responsible_id"),
      open_for_volunteers: form.get("open_for_volunteers") === "on", max_volunteers: maxRaw,
      needs_approval: form.get("needs_approval") === "on", recurrence,
    },
    p_assignees: assignees,
  });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/aufgaben");
  redirect(`/aufgaben/${data as string}?ok=${idRaw ? "gespeichert" : "angelegt"}`);
}

export async function setTaskStatus(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = taskId(form);
  if (!id.ok) return fail(id.error);
  const status = text(form, "status");
  if (!isTaskStatus(status)) return fail("Ungültiger Status.");
  const err = await rpc("set_task_status", { p_task: id.value, p_status: status }, `/aufgaben/${id.value}`);
  if (err) return fail(err);
  if (form.get("back") === "liste") return ok("Status geändert.");
  redirect(`/aufgaben/${id.value}?ok=status`);
}

export async function approveTask(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = taskId(form);
  if (!id.ok) return fail(id.error);
  const err = await rpc("approve_task", { p_task: id.value }, `/aufgaben/${id.value}`);
  if (err) return fail(err);
  redirect(`/aufgaben/${id.value}?ok=abgenommen`);
}

export async function setProgress(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = taskId(form);
  if (!id.ok) return fail(id.error);
  const p = Number(text(form, "progress"));
  if (!Number.isInteger(p) || p < 0 || p > 100) return fail("Fortschritt: 0 bis 100 %.");
  const err = await rpc("set_task_progress", { p_task: id.value, p_progress: p }, `/aufgaben/${id.value}`);
  return err ? fail(err) : ok("Fortschritt gespeichert.");
}

export async function volunteer(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = taskId(form);
  if (!id.ok) return fail(id.error);
  const err = await rpc("volunteer_task", { p_task: id.value }, `/aufgaben/${id.value}`);
  if (err) return fail(err);
  if (form.get("back") === "liste") return ok("Übernommen – danke!");
  redirect(`/aufgaben/${id.value}?ok=uebernommen`);
}

export async function handover(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = taskId(form);
  if (!id.ok) return fail(id.error);
  const to = checkUuid(text(form, "to"));
  if (!to.ok) return fail("Bitte eine Person wählen.");
  const substitute = text(form, "mode") === "vertretung";
  const err = await rpc("handover_task", { p_task: id.value, p_to: to.value, p_substitute: substitute }, `/aufgaben/${id.value}`);
  if (err) return fail(err);
  redirect(`/aufgaben/${id.value}?ok=${substitute ? "vertretung" : "uebergeben"}`);
}

export async function addChecklist(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = taskId(form);
  if (!id.ok) return fail(id.error);
  const t = text(form, "text");
  if (!t || t.length > 200) return fail("Bitte einen Punkt (max. 200 Zeichen) eingeben.");
  const err = await rpc("task_checklist_add", { p_task: id.value, p_text: t }, `/aufgaben/${id.value}`);
  return err ? fail(err) : ok("Punkt hinzugefügt.");
}

export async function toggleChecklist(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = taskId(form);
  const item = checkUuid(text(form, "item_id"));
  if (!id.ok || !item.ok) return fail("Ungültige Angabe.");
  const err = await rpc("task_checklist_toggle", { p_id: item.value, p_done: text(form, "done") === "1" }, `/aufgaben/${id.value}`);
  return err ? fail(err) : ok("");
}

export async function removeChecklist(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = taskId(form);
  const item = checkUuid(text(form, "item_id"));
  if (!id.ok || !item.ok) return fail("Ungültige Angabe.");
  const err = await rpc("task_checklist_remove", { p_id: item.value }, `/aufgaben/${id.value}`);
  return err ? fail(err) : ok("");
}

export async function addComment(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = taskId(form);
  if (!id.ok) return fail(id.error);
  const body = text(form, "body");
  if (!body || body.length > 2000) return fail("Bitte einen Kommentar (max. 2000 Zeichen) schreiben.");
  const err = await rpc("task_comment", { p_task: id.value, p_body: body }, `/aufgaben/${id.value}`);
  return err ? fail(err) : ok("Kommentar gespeichert.");
}

export async function logTime(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = taskId(form);
  if (!id.ok) return fail(id.error);
  const h = Number(text(form, "hours").replace(",", ".") || "0");
  const m = Number(text(form, "minutes") || "0");
  const total = Math.round(h * 60 + m);
  if (!Number.isFinite(total) || total < 1 || total > 1440) return fail("Bitte eine Zeit zwischen 1 Minute und 24 Stunden angeben.");
  const day = text(form, "day");
  if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return fail("Ungültiges Datum.");
  const err = await rpc("task_log_time", { p_task: id.value, p_minutes: total, p_note: text(form, "note").slice(0, 200), p_day: day || null }, `/aufgaben/${id.value}`);
  return err ? fail(err) : ok("Zeit erfasst.");
}

export async function createTaskType(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const name = text(form, "name");
  if (name.length < 2 || name.length > 60) return fail("Der Name braucht 2 bis 60 Zeichen.");
  const err = await rpc("save_task_type", { p_name: name }, "/aufgaben/neu");
  if (err) return fail(/duplicate|unique/i.test(err) ? "Diesen Aufgabentyp gibt es schon." : err);
  return ok(`Aufgabentyp „${name}“ angelegt.`);
}

export async function saveTeam(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const name = text(form, "name");
  if (name.length < 2 || name.length > 60) return fail("Der Name braucht 2 bis 60 Zeichen.");
  const err = await rpc("save_team", { p_id: null, p_name: name, p_description: text(form, "description").slice(0, 300) }, "/aufgaben/teams");
  if (err) return fail(/duplicate|unique/i.test(err) ? "Dieses Team gibt es schon." : err);
  return ok(`Team „${name}“ angelegt.`);
}

export async function deleteTeam(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = checkUuid(text(form, "team_id"));
  if (!id.ok) return fail(id.error);
  const err = await rpc("delete_team", { p_id: id.value }, "/aufgaben/teams");
  return err ? fail(err) : ok("Team gelöscht.");
}

export async function setTeamMember(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const team = checkUuid(text(form, "team_id"));
  const user = checkUuid(text(form, "user_id"));
  if (!team.ok || !user.ok) return fail("Bitte eine Person wählen.");
  const remove = text(form, "remove") === "1";
  const err = await rpc("set_team_member", { p_team: team.value, p_user: user.value, p_lead: form.get("is_lead") === "on", p_remove: remove }, "/aufgaben/teams");
  return err ? fail(err) : ok(remove ? "Aus dem Team entfernt." : "Zum Team hinzugefügt.");
}
