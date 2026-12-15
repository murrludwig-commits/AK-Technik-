"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { MAX_FILE_BYTES, parseTags, type UploadTarget } from "@/lib/files";
import { createClient } from "@/lib/supabase/server";
import { berlinLocalToIso } from "@/lib/time";
import { checkUuid, friendlyError, text } from "@/lib/validation";

const uuidOk = (v: unknown): v is string => typeof v === "string" && checkUuid(v).ok;

/** Schritt 1: Version anlegen (prüft Rechte, Größe und Speichergrenze). */
export async function beginUpload(input: { fileId?: string | null; name: string; mime: string; size: number; target: UploadTarget }): Promise<{ ok: true; fileId: string; versionId: string; path: string } | { ok: false; error: string }> {
  if (!(input.size > 0)) return { ok: false, error: "Leere Datei." };
  if (input.size > MAX_FILE_BYTES) return { ok: false, error: `„${input.name}“ ist größer als 10 MB.` };
  if (input.fileId && !uuidOk(input.fileId)) return { ok: false, error: "Ungültige Datei." };
  const t = input.target;
  for (const v of [t.folderId, t.teamId, t.orderId, t.taskId, t.itemId, t.eventId]) if (v && !uuidOk(v)) return { ok: false, error: "Ungültiges Ziel." };
  const name = input.name.replace(/[/\\]/g, "_").trim().slice(0, 160);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("file_begin_upload", {
    p_file: input.fileId ?? null,
    p: { name, mime: input.mime.slice(0, 100), size: input.size, scope: t.scope ?? "", folder_id: t.folderId ?? "", team_id: t.teamId ?? "",
         order_id: t.orderId ?? "", task_id: t.taskId ?? "", item_id: t.itemId ?? "", event_id: t.eventId ?? "" },
  });
  if (error) return { ok: false, error: friendlyError(error.message) };
  const d = data as { file_id: string; version_id: string; path: string };
  return { ok: true, fileId: d.file_id, versionId: d.version_id, path: d.path };
}

/** Schritt 3: nach dem Hochladen echte Größe prüfen lassen; bei Fehler aufräumen. */
export async function finishUpload(versionId: string): Promise<{ ok: boolean; error?: string; fileId?: string }> {
  if (!uuidOk(versionId)) return { ok: false, error: "Ungültig." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("file_finish_upload", { p_version: versionId });
  const r = data as { ok: boolean; error?: string; path?: string; file_id?: string } | null;
  if (error || !r?.ok) {
    if (r?.path) await supabase.storage.from("files").remove([r.path]);
    await supabase.rpc("file_abort_upload", { p_version: versionId });
    return { ok: false, error: error ? friendlyError(error.message) : r?.error };
  }
  revalidatePath("/dateien");
  return { ok: true, fileId: r.file_id };
}

/** Hochladen abgebrochen (z. B. Netzfehler): Speicher und Eintrag aufräumen. */
export async function abortUpload(versionId: string, path: string): Promise<void> {
  if (!uuidOk(versionId)) return;
  const supabase = await createClient();
  if (path) await supabase.storage.from("files").remove([path]);
  await supabase.rpc("file_abort_upload", { p_version: versionId });
}

function back(form: FormData, fallback: string) {
  const b = text(form, "back");
  return b.startsWith("/") && !b.startsWith("//") ? b : fallback;
}

export async function updateFile(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = checkUuid(text(form, "file_id"));
  if (!id.ok) return fail(id.error);
  const name = text(form, "name");
  if (!name || /[/\\]/.test(name) || name.length > 160) return fail("Ungültiger Dateiname (keine Schrägstriche, max. 160 Zeichen).");
  const supabase = await createClient();
  const { error } = await supabase.rpc("file_update", { p_file: id.value, p_name: name, p_description: text(form, "description").slice(0, 1000), p_tags: parseTags(text(form, "tags")) });
  if (error) return fail(friendlyError(error.message));
  revalidatePath(`/dateien/datei/${id.value}`);
  return ok("Gespeichert.");
}

export async function moveFile(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = checkUuid(text(form, "file_id"));
  if (!id.ok) return fail(id.error);
  const target = text(form, "target"); // „f:<uuid>“ oder „gemeinsam“/„privat“
  const m = /^f:([0-9a-f-]{36})$/.exec(target);
  if (!m && !["gemeinsam", "privat"].includes(target)) return fail("Bitte ein Ziel wählen.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("file_move", { p_file: id.value, p_folder: m ? m[1] : null, p_scope: m ? null : target });
  if (error) return fail(friendlyError(error.message));
  revalidatePath(`/dateien/datei/${id.value}`);
  return ok("Verschoben.");
}

export async function trashFile(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = checkUuid(text(form, "file_id"));
  if (!id.ok) return fail(id.error);
  const restore = text(form, "restore") === "1";
  const supabase = await createClient();
  const { error } = await supabase.rpc("file_trash", { p_file: id.value, p_restore: restore });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/dateien");
  revalidatePath(`/dateien/datei/${id.value}`);
  if (text(form, "back")) redirect(back(form, "/dateien"));
  return ok(restore ? "Wiederhergestellt." : "In den Papierkorb gelegt.");
}

/** Endgültig löschen: erst die Dateien im Speicher (solange sie noch lesbar sind), dann den Eintrag. */
export async function purgeFile(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = checkUuid(text(form, "file_id"));
  if (!id.ok) return fail(id.error);
  const supabase = await createClient();
  const { data: f } = await supabase.from("files").select("deleted_at").eq("id", id.value).maybeSingle();
  if (!f?.deleted_at) return fail("Nur Dateien im Papierkorb können endgültig gelöscht werden.");
  const { data: versions } = await supabase.from("file_versions").select("path").eq("file_id", id.value);
  const paths = (versions ?? []).map((v) => v.path);
  if (paths.length) {
    const { error: se } = await supabase.storage.from("files").remove(paths);
    if (se) return fail(`Speicher konnte nicht geleert werden: ${se.message}`);
  }
  const { error } = await supabase.rpc("file_purge", { p_file: id.value });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/dateien");
  redirect(back(form, "/dateien?bereich=papierkorb&ok=geloescht"));
}

export async function restoreVersion(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const v = checkUuid(text(form, "version_id"));
  const id = checkUuid(text(form, "file_id"));
  if (!v.ok || !id.ok) return fail("Ungültig.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("file_restore_version", { p_version: v.value });
  if (error) return fail(friendlyError(error.message));
  revalidatePath(`/dateien/datei/${id.value}`);
  return ok("Diese Version ist jetzt aktuell.");
}

export async function toggleFavorite(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = checkUuid(text(form, "file_id"));
  if (!id.ok) return fail(id.error);
  const on = text(form, "on") === "1";
  const supabase = await createClient();
  const { error } = await supabase.rpc("file_favorite", { p_file: id.value, p_on: on });
  if (error) return fail(friendlyError(error.message));
  revalidatePath(`/dateien/datei/${id.value}`);
  revalidatePath("/dateien");
  return ok(on ? "Zu Favoriten hinzugefügt." : "Aus Favoriten entfernt.");
}

export async function shareFile(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const fileId = text(form, "file_id");
  const folderId = text(form, "folder_id");
  if ((fileId && !uuidOk(fileId)) || (folderId && !uuidOk(folderId)) || (!fileId && !folderId)) return fail("Ungültig.");
  const who = text(form, "who"); // „u:<uuid>“ oder „t:<uuid>“
  const m = /^([ut]):([0-9a-f-]{36})$/.exec(who);
  if (!m) return fail("Bitte eine Person oder ein Team wählen.");
  const expRaw = text(form, "expires");
  const expires = expRaw ? berlinLocalToIso(expRaw) : null;
  if (expRaw && !expires) return fail("Ungültiges Ablaufdatum.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("file_share", {
    p_file: fileId || null, p_folder: folderId || null, p_user: m[1] === "u" ? m[2] : null, p_team: m[1] === "t" ? m[2] : null,
    p_edit: text(form, "can_edit") === "on", p_expires: expires,
  });
  if (error) return fail(friendlyError(error.message));
  revalidatePath(fileId ? `/dateien/datei/${fileId}` : "/dateien");
  return ok("Freigegeben.");
}

export async function unshare(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = checkUuid(text(form, "share_id"));
  if (!id.ok) return fail(id.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("file_unshare", { p_share: id.value });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/dateien", "layout");
  return ok("Freigabe widerrufen.");
}

export async function saveFolder(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const name = text(form, "name");
  if (!name || name.length > 80 || /[/\\]/.test(name)) return fail("Ordnername: 1 bis 80 Zeichen, keine Schrägstriche.");
  const id = text(form, "folder_id"), parent = text(form, "parent_id"), team = text(form, "team_id");
  for (const v of [id, parent, team]) if (v && !uuidOk(v)) return fail("Ungültig.");
  const scope = text(form, "scope");
  const supabase = await createClient();
  const { error } = await supabase.rpc("folder_save", { p_id: id || null, p_parent: parent || null, p_name: name, p_scope: scope || null, p_team: team || null });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/dateien");
  return ok(id ? "Ordner umbenannt." : `Ordner „${name}“ angelegt.`);
}

export async function trashFolder(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = checkUuid(text(form, "folder_id"));
  if (!id.ok) return fail(id.error);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("folder_trash", { p_id: id.value });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/dateien");
  redirect(back(form, `/dateien?ok=ordner-papierkorb&n=${Number(data) || 0}`));
}

/** Kopie anlegen: neue Datei im selben Bereich, Inhalt im Speicher kopiert. */
export async function copyFile(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = checkUuid(text(form, "file_id"));
  if (!id.ok) return fail(id.error);
  const supabase = await createClient();
  const { data: f } = await supabase.from("files").select("name, mime, size_bytes, scope, folder_id, team_id, order_id, task_id, item_id, event_id, current_version_id").eq("id", id.value).maybeSingle();
  if (!f?.current_version_id) return fail("Datei nicht gefunden.");
  const { data: v } = await supabase.from("file_versions").select("path").eq("id", f.current_version_id).maybeSingle();
  if (!v) return fail("Version nicht gefunden.");
  const dot = f.name.lastIndexOf(".");
  const name = dot > 0 ? `${f.name.slice(0, dot)} (Kopie)${f.name.slice(dot)}` : `${f.name} (Kopie)`;
  const begin = await beginUpload({
    name, mime: f.mime ?? "application/octet-stream", size: Math.max(1, f.size_bytes),
    target: f.scope === "anhang"
      ? { orderId: f.order_id, taskId: f.task_id, itemId: f.item_id, eventId: f.event_id }
      : { scope: f.scope as UploadTarget["scope"], folderId: f.folder_id, teamId: f.team_id },
  });
  if (!begin.ok) return fail(begin.error);
  const { error: ce } = await supabase.storage.from("files").copy(v.path, begin.path);
  if (ce) { await supabase.rpc("file_abort_upload", { p_version: begin.versionId }); return fail(`Kopieren fehlgeschlagen: ${ce.message}`); }
  const fin = await finishUpload(begin.versionId);
  if (!fin.ok) return fail(fin.error ?? "Kopieren fehlgeschlagen.");
  redirect(`/dateien/datei/${begin.fileId}?ok=kopie`);
}

export async function setQuota(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const user = checkUuid(text(form, "user_id"));
  if (!user.ok) return fail(user.error);
  const mode = text(form, "mode");
  const mb = Number(text(form, "limit_mb"));
  if (mode === "zahl" && (!Number.isInteger(mb) || mb < 0 || mb > 100000)) return fail("Grenze: ganze Zahl in MB.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_file_quota", { p_user: user.value, p_limit_mb: mode === "unbegrenzt" ? null : mb, p_reset: mode === "standard" });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/dateien");
  return ok("Speichergrenze gespeichert.");
}
