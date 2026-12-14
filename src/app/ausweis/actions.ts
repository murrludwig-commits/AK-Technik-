"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { friendlyError } from "@/lib/validation";

export interface BadgeToken {
  token: string;
  expiresAt: string;
}

/** Neue kurzlebige Ausweis-Kennung (90 s) für den angemeldeten Benutzer. */
export async function issueBadgeToken(): Promise<BadgeToken | { error: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("issue_badge_token");
  if (error) return { error: friendlyError(error.message) };
  const d = data as { token: string; expires_at: string };
  return { token: d.token, expiresAt: d.expires_at };
}

const AVATAR_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** Eigenes Profilfoto hochladen (ersetzt das bisherige). */
export async function uploadAvatar(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const file = form.get("avatar");
  if (!(file instanceof File) || file.size === 0) return fail("Bitte ein Foto auswählen.");
  const ext = AVATAR_TYPES[file.type];
  if (!ext) return fail("Nur JPG, PNG oder WebP.");
  if (file.size > 3 * 1024 * 1024) return fail("Das Foto ist größer als 3 MB.");

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const uid = claims?.claims?.sub;
  if (!uid) return fail("Nicht angemeldet.");
  const { data: old } = await supabase.from("profiles").select("avatar_path").eq("id", uid).maybeSingle();

  const path = `${uid}/${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from("avatars").upload(path, file, { contentType: file.type });
  if (error) return fail(friendlyError(error.message));
  const { error: rpcError } = await supabase.rpc("set_own_avatar", { p_path: path });
  if (rpcError) return fail(friendlyError(rpcError.message));
  if (old?.avatar_path) await supabase.storage.from("avatars").remove([old.avatar_path]);
  revalidatePath("/profil");
  revalidatePath("/ausweis");
  return ok("Profilfoto gespeichert.");
}
