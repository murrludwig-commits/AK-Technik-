"use server";

import { revalidatePath } from "next/cache";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";
import { checkUuid, friendlyError, text } from "@/lib/validation";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** Vorgemerkte Dateien (Foto, private Dateien, Chat-Anhänge) aus dem Speicher löschen. Gibt die Anzahl der Reste zurück. */
async function purgeStorage(supabase: Supabase): Promise<number> {
  const { data } = await supabase.rpc("privacy_purge_list");
  const rows = (data ?? []) as { bucket: string; path: string }[];
  const byBucket = new Map<string, string[]>();
  for (const r of rows) byBucket.set(r.bucket, [...(byBucket.get(r.bucket) ?? []), r.path]);
  for (const [bucket, paths] of byBucket) {
    for (let i = 0; i < paths.length; i += 100) {
      const chunk = paths.slice(i, i + 100);
      await supabase.storage.from(bucket).remove(chunk);
      await supabase.rpc("privacy_purge_done", { p_bucket: bucket, p_paths: chunk });
    }
  }
  const { data: rest } = await supabase.rpc("privacy_purge_list");
  return (rest ?? []).length;
}

export async function decideDeletion(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = checkUuid(text(form, "id"));
  if (!id.ok) return fail(id.error);
  const approve = form.get("decision") === "approve";
  if (approve && form.get("confirm") !== "on") return fail("Bitte bestätige die endgültige Löschung.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_deletion", { p_id: id.value, p_approve: approve, p_note: text(form, "note") || null });
  if (error) return fail(friendlyError(error.message));
  let msg = approve ? "Konto gelöscht (anonymisiert) und Zugang gesperrt." : "Antrag abgelehnt, die Person wurde benachrichtigt.";
  if (approve) {
    const left = await purgeStorage(supabase);
    msg += left ? ` ${left} Datei(en) konnten noch nicht aus dem Speicher entfernt werden – bitte „Speicher aufräumen“ wiederholen.` : " Alle zugehörigen Dateien wurden aus dem Speicher entfernt.";
  }
  revalidatePath("/system/datenschutz");
  return ok(msg);
}

export async function retryPurge(): Promise<ActionResult> {
  const supabase = await createClient();
  const left = await purgeStorage(supabase);
  revalidatePath("/system/datenschutz");
  return left ? fail(`${left} Datei(en) konnten nicht entfernt werden.`) : ok("Speicher aufgeräumt.");
}

export async function saveRetention(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const keys = form.getAll("key").map(String);
  const supabase = await createClient();
  for (const key of keys) {
    const days = Number(text(form, `days_${key}`));
    if (!Number.isInteger(days) || days < 7 || days > 3650) return fail("Bitte für jede Frist 7 bis 3650 Tage angeben.");
    const { error } = await supabase.rpc("retention_rule_save", { p_key: key, p_days: days, p_enabled: form.get(`on_${key}`) === "on" });
    if (error) return fail(friendlyError(error.message));
  }
  revalidatePath("/system/datenschutz");
  return ok("Fristen gespeichert.");
}

export async function runRetention(): Promise<ActionResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("run_retention");
  if (error) return fail(friendlyError(error.message));
  const left = await purgeStorage(supabase);
  const r = (data ?? {}) as Record<string, number>;
  const total = Object.values(r).reduce((a, b) => a + Number(b), 0);
  revalidatePath("/system/datenschutz");
  return ok(total ? `Bereinigung abgeschlossen: ${total} Einträge gelöscht bzw. anonymisiert.${left ? ` ${left} Datei(en) noch offen.` : ""}` : "Bereinigung abgeschlossen: Nichts war älter als die Fristen.");
}

export async function saveConsentKind(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const label = text(form, "label");
  if (label.length < 2 || label.length > 80) return fail("Bitte eine Bezeichnung mit 2 bis 80 Zeichen angeben.");
  let key = text(form, "key");
  if (!key) {
    key = label.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
      .replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40);
  }
  if (!/^[a-z0-9_]{2,40}$/.test(key)) return fail("Die Bezeichnung braucht mindestens zwei Buchstaben oder Ziffern.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("consent_kind_save", {
    p_key: key, p_label: label, p_description: text(form, "description"), p_active: form.get("active") !== "off",
  });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/system/datenschutz");
  return ok("Einwilligung gespeichert.");
}
