"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { baseMime, isAllowedMime, MAX_CHAT_FILE, type ChatMessage } from "@/lib/chat";
import { createClient } from "@/lib/supabase/server";
import { checkUuid, friendlyError, text } from "@/lib/validation";

const MSG_COLS = "id, sender_id, body, reply_to, attachment_path, attachment_name, attachment_mime, attachment_size, created_at, edited_at, deleted_at";

/** Nachrichten laden (neueste zuerst, `before` für ältere) inkl. kurzlebiger Dateilinks. */
export async function loadMessages(conversationId: string, before?: string): Promise<{ ok: true; messages: ChatMessage[] } | { ok: false; error: string }> {
  if (!checkUuid(conversationId).ok) return { ok: false, error: "Ungültiger Chat." };
  const supabase = await createClient();
  let q = supabase.from("messages").select(MSG_COLS).eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(60);
  if (before && !Number.isNaN(Date.parse(before))) q = q.lt("created_at", before);
  const { data, error } = await q;
  if (error) return { ok: false, error: friendlyError(error.message) };
  const rows = (data ?? []) as ChatMessage[];
  const paths = rows.map((r) => r.attachment_path).filter((p): p is string => Boolean(p));
  if (paths.length) {
    const { data: signed } = await supabase.storage.from("chat-files").createSignedUrls(paths, 3600);
    const map = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
    for (const r of rows) if (r.attachment_path) r.url = map.get(r.attachment_path) ?? null;
  }
  return { ok: true, messages: rows.reverse() };
}

/** Eine einzelne (neue) Nachricht – für die Live-Aktualisierung. */
export async function loadMessage(id: string): Promise<ChatMessage | null> {
  if (!checkUuid(id).ok) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("messages").select(MSG_COLS).eq("id", id).maybeSingle();
  if (!data) return null;
  const m = data as ChatMessage;
  if (m.attachment_path) {
    const { data: s } = await supabase.storage.from("chat-files").createSignedUrl(m.attachment_path, 3600);
    m.url = s?.signedUrl ?? null;
  }
  return m;
}

export async function sendMessage(input: {
  conversationId: string; body: string; replyTo?: string | null;
  attachment?: { path: string; name: string; mime: string; size: number } | null;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (!checkUuid(input.conversationId).ok) return { ok: false, error: "Ungültiger Chat." };
  if (input.replyTo && !checkUuid(input.replyTo).ok) return { ok: false, error: "Ungültiges Zitat." };
  const body = (input.body ?? "").trim();
  if (body.length > 4000) return { ok: false, error: "Die Nachricht ist zu lang (max. 4000 Zeichen)." };
  const a = input.attachment;
  if (a) {
    if (!isAllowedMime(a.mime)) return { ok: false, error: "Diese Dateiart ist nicht erlaubt." };
    if (!(a.size > 0 && a.size <= MAX_CHAT_FILE)) return { ok: false, error: "Die Datei ist größer als 25 MB." };
  }
  if (!body && !a) return { ok: false, error: "Leere Nachricht." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("chat_send", {
    p_conv: input.conversationId,
    p_body: body,
    p_reply_to: input.replyTo || null,
    p_attachment: a ? { path: a.path, name: a.name.slice(0, 200), mime: baseMime(a.mime), size: a.size } : null,
  });
  if (error) return { ok: false, error: friendlyError(error.message) };
  return { ok: true, id: data as string };
}

export async function editMessage(id: string, body: string): Promise<{ ok: boolean; error?: string }> {
  if (!checkUuid(id).ok) return { ok: false, error: "Ungültige Nachricht." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("chat_edit", { p_msg: id, p_body: body });
  return error ? { ok: false, error: friendlyError(error.message) } : { ok: true };
}

export async function deleteMessage(id: string): Promise<{ ok: boolean; error?: string }> {
  if (!checkUuid(id).ok) return { ok: false, error: "Ungültige Nachricht." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("chat_delete", { p_msg: id });
  if (error) return { ok: false, error: friendlyError(error.message) };
  if (data) await supabase.storage.from("chat-files").remove([data as string]);
  return { ok: true };
}

export async function markRead(conversationId: string): Promise<void> {
  if (!checkUuid(conversationId).ok) return;
  const supabase = await createClient();
  await supabase.rpc("chat_mark_read", { p_conv: conversationId });
}

export async function setMuted(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = checkUuid(text(form, "conversation_id"));
  if (!id.ok) return fail(id.error);
  const muted = text(form, "muted") === "1";
  const supabase = await createClient();
  const { error } = await supabase.rpc("chat_set_muted", { p_conv: id.value, p_muted: muted });
  if (error) return fail(friendlyError(error.message));
  revalidatePath(`/chat/${id.value}`);
  return ok(muted ? "Chat stummgeschaltet." : "Benachrichtigungen wieder an.");
}

export async function openDirect(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const user = checkUuid(text(form, "user_id"));
  if (!user.ok) return fail("Bitte eine Person wählen.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("chat_open_direct", { p_user: user.value });
  if (error) return fail(friendlyError(error.message));
  redirect(`/chat/${data as string}`);
}

export async function createGroup(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const title = text(form, "title");
  if (title.length < 2 || title.length > 80) return fail("Der Gruppenname braucht 2 bis 80 Zeichen.");
  const members = form.getAll("members").filter((v): v is string => typeof v === "string" && checkUuid(v).ok);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("chat_create_group", { p_title: title, p_members: members });
  if (error) return fail(friendlyError(error.message));
  redirect(`/chat/${data as string}`);
}

export async function groupMember(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const conv = checkUuid(text(form, "conversation_id"));
  const user = checkUuid(text(form, "user_id"));
  if (!conv.ok || !user.ok) return fail("Bitte eine Person wählen.");
  const remove = text(form, "remove") === "1";
  const supabase = await createClient();
  const { error } = await supabase.rpc("chat_group_member", { p_conv: conv.value, p_user: user.value, p_remove: remove });
  if (error) return fail(friendlyError(error.message));
  if (remove && text(form, "self") === "1") redirect("/chat");
  revalidatePath(`/chat/${conv.value}`);
  return ok(remove ? "Aus der Gruppe entfernt." : "Zur Gruppe hinzugefügt.");
}

/** Öffnet (und legt bei Bedarf an) Team-, Auftrags-, Klassen- oder den zentralen Chat. */
export async function openChatFor(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const kind = text(form, "kind");
  if (!["zentral", "team", "auftrag", "klasse"].includes(kind)) return fail("Unbekannte Chat-Art.");
  const ref = text(form, "ref");
  if (ref && !checkUuid(ref).ok) return fail("Ungültige Angabe.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("chat_for", { p_kind: kind, p_ref: ref || null });
  if (error) return fail(friendlyError(error.message));
  redirect(`/chat/${data as string}`);
}
