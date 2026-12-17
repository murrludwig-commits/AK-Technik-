"use server";

import { revalidatePath } from "next/cache";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";
import { checkUuid, friendlyError, text } from "@/lib/validation";

/** Schritt 1: Platz für ein Foto anlegen. Die Datenbank prüft Mitgliedschaft und Auftrag. */
export async function galleryBegin(input: { caption: string; orderId?: string; width: number; height: number }):
  Promise<{ ok: true; id: string; path: string; thumbPath: string } | { ok: false; error: string }> {
  const order = input.orderId ? checkUuid(input.orderId) : null;
  if (order && !order.ok) return { ok: false, error: "Ungültiger Auftrag." };
  const w = Math.round(input.width), h = Math.round(input.height);
  if (!(w > 0 && w <= 10000 && h > 0 && h <= 10000)) return { ok: false, error: "Ungültige Bildgröße." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("gallery_begin", {
    p_caption: String(input.caption ?? "").slice(0, 200), p_order: order?.ok ? order.value : null, p_width: w, p_height: h,
  });
  const row = (data as { id: string; path: string; thumb_path: string }[] | null)?.[0];
  if (error || !row) return { ok: false, error: friendlyError(error?.message ?? "Unbekannter Fehler") };
  return { ok: true, id: row.id, path: row.path, thumbPath: row.thumb_path };
}

/** Schritt 3: Abschluss – das Foto wird für alle Mitglieder sichtbar. */
export async function galleryFinish(id: string): Promise<{ ok: boolean; error?: string }> {
  const v = checkUuid(id);
  if (!v.ok) return { ok: false, error: v.error };
  const supabase = await createClient();
  const { error } = await supabase.rpc("gallery_finish", { p_id: v.value });
  if (error) return { ok: false, error: friendlyError(error.message) };
  revalidatePath("/galerie");
  return { ok: true };
}

/** Foto löschen (eigenes oder als Admin): erst die Dateien, dann den Eintrag (die Datenbank prüft das Recht). */
async function removePhoto(id: string): Promise<string | null> {
  const supabase = await createClient();
  const { data: row } = await supabase.from("gallery_photos").select("path, thumb_path").eq("id", id).maybeSingle();
  if (!row) return "Foto nicht gefunden.";
  const { data, error } = await supabase.rpc("gallery_delete", { p_id: id, p_dry_run: true });
  if (error) return friendlyError(error.message);
  const paths = (data as string[] | null) ?? [row.path, row.thumb_path];
  await supabase.storage.from("gallery").remove(paths);
  const del = await supabase.rpc("gallery_delete", { p_id: id, p_dry_run: false });
  if (del.error) return friendlyError(del.error.message);
  revalidatePath("/galerie");
  revalidatePath("/fotos");
  return null;
}

export async function galleryAbort(id: string): Promise<void> {
  if (checkUuid(id).ok) await removePhoto(id);
}

export async function deletePhoto(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = checkUuid(text(form, "photo_id"));
  if (!id.ok) return fail(id.error);
  const err = await removePhoto(id.value);
  return err ? fail(err) : ok("Foto gelöscht.");
}

/** Öffentlich freigeben (Einwilligung muss bestätigt sein) oder wieder intern machen. */
export async function publishPhoto(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = checkUuid(text(form, "photo_id"));
  if (!id.ok) return fail(id.error);
  const pub = text(form, "public") === "1";
  const consent = form.get("consent") === "on";
  if (pub && !consent) return fail("Bitte die Einwilligung bestätigen.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("gallery_publish", { p_id: id.value, p_public: pub, p_consent: consent });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/galerie");
  revalidatePath("/fotos");
  return ok(pub ? "Foto ist jetzt öffentlich." : "Foto ist wieder nur intern sichtbar.");
}
