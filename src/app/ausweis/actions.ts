"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { ROLE_COLOR_KEYS, normalizeBadgeNumber } from "@/lib/badge";
import { berlinLocalToIso } from "@/lib/time";
import { checkUuid, friendlyError, text } from "@/lib/validation";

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

// ---------------------------------------------------------------- Phase 7: Ausweise verwalten

/** Eigenen Ausweis als verloren melden (sperrt sofort, informiert die Verwalter). */
export async function reportLost(_p: ActionResult, form: FormData): Promise<ActionResult> {
  if (text(form, "confirm") !== "1") return fail("Bitte bestätigen, dass der Ausweis verloren ist.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("report_badge_lost");
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/ausweis");
  redirect("/ausweis?ok=verloren");
}

function cardId(form: FormData): string | null {
  const c = checkUuid(text(form, "card_id"));
  return c.ok ? c.value : null;
}

export async function setCardStatus(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = cardId(form);
  if (!id) return fail("Ungültige Karte.");
  const status = text(form, "status");
  if (status !== "aktiv" && status !== "gesperrt") return fail("Ungültiger Status.");
  const reason = text(form, "reason");
  if (status === "gesperrt" && reason.length < 3) return fail("Bitte einen Grund für die Sperre angeben.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("badge_set_status", { p_card: id, p_status: status, p_reason: reason.slice(0, 300) });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/ausweis/verwaltung");
  redirect(`/ausweis/verwaltung?ok=${status === "gesperrt" ? "gesperrt" : "entsperrt"}`);
}

export async function reissueCard(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = cardId(form);
  if (!id) return fail("Ungültige Karte.");
  if (text(form, "confirm") !== "1") return fail("Bitte bestätigen: Die alte Karte wird sofort ungültig.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("badge_reissue", { p_card: id });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/ausweis/verwaltung");
  redirect(`/ausweis/verwaltung?ok=neu&karte=${data as string}`);
}

export async function createVisitor(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const name = text(form, "name");
  if (name.length < 2 || name.length > 120) return fail("Bitte den Namen (2 bis 120 Zeichen) angeben.");
  const from = berlinLocalToIso(text(form, "valid_from"));
  const until = berlinLocalToIso(text(form, "valid_until"));
  if (!from || !until) return fail("Bitte Beginn und Ende angeben.");
  if (until <= from) return fail("Das Ende muss nach dem Beginn liegen.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("badge_visitor_create", {
    p: { name, org: text(form, "org").slice(0, 120), purpose: text(form, "purpose").slice(0, 200), valid_from: from, valid_until: until },
  });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/ausweis/verwaltung");
  redirect(`/ausweis/verwaltung?ok=besucher&karte=${data as string}#besucher`);
}

const LOGO_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

export async function saveDesign(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const title = text(form, "title");
  if (title.length < 1 || title.length > 40) return fail("Der Titel braucht 1 bis 40 Zeichen.");
  const subtitle = text(form, "subtitle");
  if (subtitle.length > 60) return fail("Der Untertitel darf höchstens 60 Zeichen haben.");
  const colors: Record<string, string> = {};
  for (const k of ROLE_COLOR_KEYS) {
    const v = text(form, `color_${k}`);
    if (v && !/^#[0-9a-f]{6}$/i.test(v)) return fail("Ungültige Farbe.");
    if (v) colors[k] = v;
  }
  const supabase = await createClient();
  const { data: old } = await supabase.from("badge_design").select("logo_path").maybeSingle();
  const payload: Record<string, unknown> = { title, subtitle, colors };

  const file = form.get("logo");
  if (file instanceof File && file.size > 0) {
    const ext = LOGO_TYPES[file.type];
    if (!ext) return fail("Logo nur als PNG, JPG oder WebP.");
    if (file.size > 1024 * 1024) return fail("Das Logo ist größer als 1 MB.");
    const path = `logo-${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from("branding").upload(path, file, { contentType: file.type });
    if (error) return fail(friendlyError(error.message));
    payload.logo_path = path;
  } else if (text(form, "remove_logo") === "1") {
    payload.logo_path = "";
  }

  const { error } = await supabase.rpc("badge_design_save", { p: payload });
  if (error) return fail(friendlyError(error.message));
  if ("logo_path" in payload && old?.logo_path) await supabase.storage.from("branding").remove([old.logo_path as string]);
  revalidatePath("/ausweis");
  revalidatePath("/ausweis/verwaltung");
  return ok("Ausweis-Design gespeichert.");
}

/** Manuelle Prüfung per Karten- oder Mitgliedsnummer. */
export async function checkNumber(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const n = normalizeBadgeNumber(text(form, "number"));
  if (!n) return fail("Bitte eine Kartennummer (z. B. K-00012) oder Mitgliedsnummer (z. B. AKT-0012) eingeben.");
  redirect(`/ausweis/pruefen/nr/${n}`);
}

/** Besucher-Link (ohne Anmeldung): neue kurzlebige Kennung. */
export async function issueVisitorToken(link: string): Promise<BadgeToken | { error: string }> {
  if (!/^[0-9a-f]{32}$/.test(link)) return { error: "Ungültiger Besucherausweis." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("issue_visitor_token", { p_link: link });
  if (error) return { error: friendlyError(error.message) };
  const d = data as { token: string; expires_at: string };
  return { token: d.token, expiresAt: d.expires_at };
}

export async function issueCard(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const u = checkUuid(text(form, "user_id"));
  if (!u.ok) return fail("Ungültiges Mitglied.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("badge_issue", { p_user: u.value });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/ausweis/verwaltung");
  redirect("/ausweis/verwaltung?ok=ausgestellt");
}
