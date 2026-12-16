"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";
import { friendlyError, text } from "@/lib/validation";

export interface TotpStart { factorId: string; qr: string; secret: string; error?: string }

/** Zwei-Faktor-Einrichtung starten: QR-Code für die Authenticator-App. Unfertige frühere Versuche werden entfernt. */
export async function startTotp(): Promise<TotpStart> {
  const supabase = await createClient();
  const { data: list } = await supabase.auth.mfa.listFactors();
  for (const f of list?.all ?? []) {
    if (f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
  }
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `Authenticator ${new Date().toISOString().slice(0, 10)}`, issuer: "AK Technik Center" });
  if (error || !data) return { factorId: "", qr: "", secret: "", error: friendlyError(error?.message) };
  return { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
}

export async function confirmTotp(factorId: string, code: string): Promise<{ ok: boolean; error?: string }> {
  if (!/^[0-9a-f-]{36}$/.test(factorId) || !/^\d{6}$/.test(code.replace(/\s+/g, ""))) return { ok: false, error: "Bitte den 6-stelligen Code eingeben." };
  const supabase = await createClient();
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.replace(/\s+/g, "") });
  if (error) return { ok: false, error: "Der Code stimmt nicht. Prüfe die Uhrzeit des Handys und gib den aktuellen Code ein." };
  revalidatePath("/profil/sicherheit");
  return { ok: true };
}

export async function removeTotp(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = text(form, "factor");
  if (!/^[0-9a-f-]{36}$/.test(id)) return fail("Unbekannter Faktor.");
  if (form.get("confirm") !== "on") return fail("Bitte bestätige das Ausschalten.");
  const supabase = await createClient();
  const { error } = await supabase.auth.mfa.unenroll({ factorId: id });
  if (error) return fail(friendlyError(error.message));
  await supabase.auth.refreshSession();
  revalidatePath("/profil/sicherheit");
  return ok("Zwei-Faktor-Anmeldung ausgeschaltet.");
}

export async function savePin(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const pin = text(form, "pin");
  if (pin !== text(form, "pin_repeat")) return fail("Die beiden PINs stimmen nicht überein.");
  const minutes = Number(text(form, "minutes") || "5");
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_pin", { p_pin: pin, p_minutes: minutes });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/", "layout");
  return ok("PIN gespeichert. Die App sperrt sich jetzt nach der eingestellten Zeit ohne Benutzung.");
}

export async function deletePin(): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_pin");
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/", "layout");
  return ok("PIN-Sperre ausgeschaltet.");
}

/** PIN der Bildschirmsperre prüfen; nach 5 Fehlversuchen meldet die Datenbank ab. */
export async function unlockWithPin(pin: string): Promise<{ ok: boolean; remaining?: number; signedOut?: boolean }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("verify_pin", { p_pin: pin });
  if (error) return { ok: false };
  const r = data as { ok: boolean; remaining?: number; signed_out?: boolean };
  if (r.signed_out) {
    await supabase.auth.signOut();
    redirect("/anmelden");
  }
  return { ok: r.ok, remaining: r.remaining };
}
