"use server";

import { revalidatePath } from "next/cache";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";
import { friendlyError, text } from "@/lib/validation";

type FnResult = { ok?: boolean; error?: string; verified?: boolean; rows?: number; restored?: number; failed?: number; inSicherung?: number };

async function callBackup(body: Record<string, string>): Promise<FnResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.functions.invoke("backup", { body });
  if (error) {
    // Fehlermeldung der Funktion auslesen, falls vorhanden
    const ctx = (error as { context?: Response }).context;
    try {
      const j = ctx ? ((await ctx.json()) as FnResult) : null;
      if (j?.error) return { error: j.error };
    } catch { /* keine JSON-Antwort */ }
    return { error: error.message };
  }
  return (data ?? {}) as FnResult;
}

export async function createBackup(): Promise<ActionResult> {
  const r = await callBackup({ action: "create" });
  revalidatePath("/system/backups");
  if (r.error) return fail(`Sicherung fehlgeschlagen: ${r.error}`);
  return ok(r.verified ? `Sicherung erstellt und geprüft (${r.rows ?? 0} Einträge).` : "Sicherung erstellt, aber die Prüfung ist fehlgeschlagen – siehe Verlauf.");
}

export async function restoreTable(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const path = text(form, "path");
  const table = text(form, "table");
  if (!path || !/^[a-z_]{2,63}$/.test(table)) return fail("Bitte Sicherung und Bereich auswählen.");
  if (form.get("confirm") !== "on") return fail("Bitte bestätige die Wiederherstellung.");
  const r = await callBackup({ action: "restore", path, table });
  revalidatePath("/system/backups");
  if (r.error) return fail(friendlyError(r.error));
  return ok(`${r.restored ?? 0} gelöschte Einträge zurückgeholt (von ${r.inSicherung ?? 0} in der Sicherung; vorhandene bleiben unverändert)${r.failed ? `, ${r.failed} nicht möglich (fehlende Verknüpfung)` : ""}.`);
}

export async function saveKeep(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const auto = Number(text(form, "auto"));
  const manual = Number(text(form, "manual"));
  const supabase = await createClient();
  const { error } = await supabase.rpc("backup_set_keep", { p_auto: auto, p_manual: manual });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/system/backups");
  return ok("Gespeichert. Ältere Sicherungen werden bei der nächsten Sicherung gelöscht.");
}
