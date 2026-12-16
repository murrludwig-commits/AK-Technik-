"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { fail, type ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";
import { friendlyError, text } from "@/lib/validation";

/** Zweiten Faktor bei der Anmeldung bestätigen (6-stelliger Code aus der Authenticator-App). */
export async function verifySecondFactor(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const code = text(form, "code").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(code)) return fail("Bitte den 6-stelligen Code aus deiner App eingeben.");
  const supabase = await createClient();
  const { data: factors, error: fErr } = await supabase.auth.mfa.listFactors();
  if (fErr) return fail(friendlyError(fErr.message));
  const totp = factors?.totp.find((f) => f.status === "verified");
  if (!totp) { revalidatePath("/", "layout"); redirect("/"); }
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: totp.id, code });
  if (error) return fail("Der Code stimmt nicht oder ist abgelaufen. Bitte den aktuellen Code eingeben.");
  revalidatePath("/", "layout");
  redirect("/");
}
