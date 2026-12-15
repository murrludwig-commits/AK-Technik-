"use server";

import { revalidatePath } from "next/cache";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { can, getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { checkUuid, friendlyError, text } from "@/lib/validation";

const TYPES = ["application/pdf", "text/plain", "text/markdown", "text/csv"];

/** Text aus einer bereits hochgeladenen Datei lesen und in der Wissensablage speichern. */
export async function importKnowledge(input: { path: string; title: string; mime: string; size: number }): Promise<{ ok: boolean; message: string }> {
  const user = await getCurrentUser();
  if (!user || !can(user, "ai.manage")) return { ok: false, message: "Dafür fehlt dir das Recht ai.manage." };
  if (!/^[0-9a-f-]{36}\/[A-Za-z0-9._-]{1,140}$/.test(input.path)) return { ok: false, message: "Ungültiger Dateipfad." };
  if (!TYPES.includes(input.mime)) return { ok: false, message: "Nur PDF oder Textdateien." };
  const title = input.title.trim().slice(0, 120);
  if (title.length < 2) return { ok: false, message: "Bitte einen Titel angeben." };
  const supabase = await createClient();
  const { data: blob, error } = await supabase.storage.from("knowledge").download(input.path);
  if (error || !blob) return { ok: false, message: `Datei nicht lesbar: ${friendlyError(error?.message)}` };
  let content = "";
  try {
    if (input.mime === "application/pdf") {
      const { extractText, getDocumentProxy } = await import("unpdf");
      const doc = await getDocumentProxy(new Uint8Array(await blob.arrayBuffer()));
      content = (await extractText(doc, { mergePages: true })).text;
    } else {
      content = await blob.text();
    }
  } catch (e) {
    await supabase.storage.from("knowledge").remove([input.path]);
    return { ok: false, message: `Der Text konnte nicht gelesen werden: ${e instanceof Error ? e.message : String(e)}` };
  }
  content = content.replace(/\u0000/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  const { error: e2 } = await supabase.rpc("save_knowledge_doc", { p_title: title, p_path: input.path, p_mime: input.mime, p_size: input.size, p_content: content });
  if (e2) {
    await supabase.storage.from("knowledge").remove([input.path]);
    return { ok: false, message: friendlyError(e2.message) };
  }
  revalidatePath("/ki/einstellungen");
  return {
    ok: true,
    message: content.length < 50
      ? `„${title}“ gespeichert, aber es wurde kaum Text gefunden (z. B. eingescannte Seiten ohne Text). Die Suche findet darin dann nichts.`
      : `„${title}“ gespeichert (${content.length.toLocaleString("de-DE")} Zeichen durchsuchbar).`,
  };
}

export async function deleteKnowledge(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = checkUuid(text(form, "doc_id"));
  if (!id.ok) return fail(id.error);
  const supabase = await createClient();
  const { data: path, error } = await supabase.rpc("delete_knowledge_doc", { p_id: id.value });
  if (error) return fail(friendlyError(error.message));
  if (path) await supabase.storage.from("knowledge").remove([path as string]);
  revalidatePath("/ki/einstellungen");
  return ok("Dokument gelöscht.");
}

export async function saveExtras(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const mode = text(form, "mode");
  if (mode !== "geraet" && mode !== "befehle" && mode !== "ki") return fail("Bitte eine Betriebsart wählen.");
  const code = text(form, "signalpult_code").toLowerCase().replace(/\s+/g, "-");
  if (code && !/^[a-z0-9]{10,20}-[0-9]{4}$/.test(code)) return fail("Der Signalpult-Code hat die Form „kanal-1234“ (wie im Signalpult unter „Fernbedienung erlauben“ angezeigt).");
  const supabase = await createClient();
  const { error } = await supabase.rpc("ai_save_extras", { p_mode: mode, p_signalpult_code: code });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/ki/einstellungen");
  revalidatePath("/", "layout");
  return ok(mode === "befehle" ? "Gespeichert – AK Info arbeitet im Befehlsmodus (ohne KI-Schlüssel)." : "Gespeichert – AK Info nutzt die echte KI.");
}
