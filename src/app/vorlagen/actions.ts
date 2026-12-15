"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";
import { contentFromForm, isTemplateKind } from "@/lib/templates";
import { checkUuid, friendlyError, text } from "@/lib/validation";

function idOf(form: FormData, key = "template_id"): string | null {
  const c = checkUuid(text(form, key));
  return c.ok ? c.value : null;
}

function done(id?: string) {
  revalidatePath("/vorlagen");
  if (id) revalidatePath(`/vorlagen/${id}`);
}

export async function saveTemplate(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const idRaw = text(form, "template_id");
  const id = idRaw ? idOf(form) : null;
  if (idRaw && !id) return fail("Ungültige Vorlage.");
  const kind = text(form, "kind");
  if (!isTemplateKind(kind)) return fail("Ungültige Vorlagenart.");
  const title = text(form, "title");
  if (title.length < 2 || title.length > 120) return fail("Der Name braucht 2 bis 120 Zeichen.");
  const description = text(form, "description");
  if (description.length > 500) return fail("Die Beschreibung darf höchstens 500 Zeichen haben.");
  const scope = text(form, "scope") || "privat";
  if (scope !== "privat" && scope !== "gemeinsam") return fail("Ungültiger Bereich.");
  const typeId = id ? null : idOf(form, "type_id");
  if (!id && !typeId) return fail("Bitte eine Vorlagenart wählen.");
  const parsed = contentFromForm(kind, (k) => text(form, k));
  if (!parsed.ok) return fail(parsed.error);

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("template_save", {
    p_id: id,
    p: { type_id: typeId, title, description, scope, content: parsed.content },
  });
  if (error) return fail(friendlyError(error.message));
  const newId = data as string;
  done(newId);
  redirect(`/vorlagen/${newId}?ok=gespeichert`);
}

export async function reviewTemplate(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = idOf(form);
  if (!id) return fail("Ungültige Vorlage.");
  const decision = text(form, "decision");
  if (decision !== "ja" && decision !== "nein") return fail("Bitte Freigeben oder Ablehnen wählen.");
  const note = text(form, "note");
  if (decision === "nein" && note.length < 3) return fail("Bitte kurz begründen, warum die Vorlage abgelehnt wird.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("template_review", { p_id: id, p_ok: decision === "ja", p_note: note.slice(0, 500) });
  if (error) return fail(friendlyError(error.message));
  done(id);
  redirect(`/vorlagen/${id}?ok=${decision === "ja" ? "freigegeben" : "abgelehnt"}`);
}

export async function archiveTemplate(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = idOf(form);
  if (!id) return fail("Ungültige Vorlage.");
  const archive = text(form, "archive") === "1";
  const supabase = await createClient();
  const { error } = await supabase.rpc("template_archive", { p_id: id, p_archive: archive });
  if (error) return fail(friendlyError(error.message));
  done(id);
  redirect(`/vorlagen/${id}?ok=${archive ? "archiviert" : "wiederhergestellt"}`);
}

export async function copyTemplate(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = idOf(form);
  if (!id) return fail("Ungültige Vorlage.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("template_copy", { p_id: id });
  if (error) return fail(friendlyError(error.message));
  done();
  redirect(`/vorlagen/${data as string}?ok=kopiert`);
}

export async function restoreTemplateVersion(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = idOf(form);
  const version = Number.parseInt(text(form, "version"), 10);
  if (!id || !Number.isInteger(version) || version < 1) return fail("Ungültige Version.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("template_restore_version", { p_id: id, p_version: version });
  if (error) return fail(friendlyError(error.message));
  done(id);
  redirect(`/vorlagen/${id}?ok=version`);
}

export async function toggleTemplateFavorite(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = idOf(form);
  if (!id) return fail("Ungültige Vorlage.");
  const on = text(form, "on") === "1";
  const supabase = await createClient();
  const { error } = await supabase.rpc("template_favorite", { p_id: id, p_on: on });
  if (error) return fail(friendlyError(error.message));
  done(id);
  return ok(on ? "Zu den Favoriten hinzugefügt." : "Aus den Favoriten entfernt.");
}

export async function saveTemplateType(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const label = text(form, "label");
  const kind = text(form, "kind");
  if (label.length < 2 || label.length > 60) return fail("Der Name braucht 2 bis 60 Zeichen.");
  if (!isTemplateKind(kind)) return fail("Bitte eine Verwendung wählen.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("template_type_save", { p_label: label, p_kind: kind });
  if (error) return fail(friendlyError(error.message));
  done();
  return ok(`Vorlagenart „${label}“ angelegt.`);
}

/** Auftrag aus einer Auftragsvorlage. Nicht reservierbare Geräte werden als Hinweis mitgegeben. */
export async function orderFromTemplate(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = idOf(form);
  if (!id) return fail("Ungültige Vorlage.");
  const date = text(form, "date");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail("Bitte ein Datum wählen.");
  const start = text(form, "start_time");
  if (start && !/^([01]\d|2[0-3]):[0-5]\d$/.test(start)) return fail("Die Uhrzeit bitte als HH:MM angeben.");
  const title = text(form, "title");
  if (title && (title.length < 2 || title.length > 120)) return fail("Der Titel braucht 2 bis 120 Zeichen.");
  const location = text(form, "location").slice(0, 120);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("order_from_template", {
    p_template: id,
    p: { date, start_time: start, title, location },
  });
  if (error) return fail(friendlyError(error.message));
  const r = data as { order_id: string; notes: string[] };
  revalidatePath("/auftraege");
  revalidatePath("/kalender");
  const hint = r.notes.length ? `&h=${encodeURIComponent(r.notes.join(" · ").slice(0, 600))}` : "";
  redirect(`/auftraege/${r.order_id}?ok=vorlage${hint}`);
}

/** Checklistenpunkte einer Vorlage in einen Auftrag übernehmen. */
export async function checklistFromTemplate(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const template = idOf(form);
  const order = idOf(form, "order_id");
  if (!template || !order) return fail("Bitte eine Vorlage und einen Auftrag wählen.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("checklist_from_template", { p_template: template, p_order: order });
  if (error) return fail(friendlyError(error.message));
  revalidatePath(`/auftraege/${order}`);
  return ok(`${data as number} Checklistenpunkte übernommen.`, { link: `/auftraege/${order}` });
}

/** Aus einem Auftrag eine Vorlage machen. */
export async function templateFromOrder(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const order = idOf(form, "order_id");
  if (!order) return fail("Ungültiger Auftrag.");
  const title = text(form, "title");
  if (title && (title.length < 2 || title.length > 120)) return fail("Der Name braucht 2 bis 120 Zeichen.");
  const scope = text(form, "scope") || "privat";
  if (scope !== "privat" && scope !== "gemeinsam") return fail("Ungültiger Bereich.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("template_from_order", { p_order: order, p_title: title, p_scope: scope });
  if (error) return fail(friendlyError(error.message));
  done();
  redirect(`/vorlagen/${data as string}?ok=aus-auftrag`);
}

/** Nachrichtenvorlage in einen Chat senden. */
export async function sendTemplateMessage(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = idOf(form);
  const conv = idOf(form, "conversation_id");
  if (!id || !conv) return fail("Bitte einen Chat wählen.");
  const supabase = await createClient();
  const { data: t } = await supabase.from("templates").select("content").eq("id", id).maybeSingle();
  const body = String((t?.content as { body?: string } | null)?.body ?? "").trim();
  if (!body) return fail("Die Vorlage enthält keinen Text.");
  const { error } = await supabase.rpc("chat_send", { p_conv: conv, p_body: body.slice(0, 4000), p_reply_to: null, p_attachment: null });
  if (error) return fail(friendlyError(error.message));
  revalidatePath(`/chat/${conv}`);
  return ok("Nachricht gesendet.", { link: `/chat/${conv}` });
}
