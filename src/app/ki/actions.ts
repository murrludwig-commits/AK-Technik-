"use server";

import { revalidatePath } from "next/cache";
import { can, getCurrentUser, type CurrentUser } from "@/lib/auth";
import type { GeminiContent, GeminiPart } from "@/lib/ai/gemini";
import { generateWith, isValidModel, providerInfo } from "@/lib/ai/providers";
import { runCommand } from "@/lib/commands/engine";
import { isProvider, type ProviderKey } from "@/lib/ai/provider-info";
import { findTool, systemPrompt, toolsFor } from "@/lib/ai/tools";
import { NOTE_PREFIX, classifyAiError, type AiStatus, type AskResult, type ChatMessage, type ChatProposal } from "@/lib/ai/types";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";
import { checkUuid, friendlyError, text } from "@/lib/validation";

const MAX_TOOL_ROUNDS = 6;
const ATTACH_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

async function activeUser(): Promise<CurrentUser | null> {
  const user = await getCurrentUser();
  if (!user || (!user.isOwner && user.profile.status !== "active")) return null;
  return user;
}

export async function getAiStatus(): Promise<AiStatus | null> {
  const user = await activeUser();
  if (!user) return null;
  const supabase = await createClient();
  const { data } = await supabase.rpc("ai_status");
  return (data as AiStatus) ?? null;
}

/** Aufeinanderfolgende Einträge derselben Rolle zusammenfassen (Gemini erwartet Abwechslung). */
function mergeTurns(turns: GeminiContent[]): GeminiContent[] {
  const out: GeminiContent[] = [];
  for (const t of turns) {
    const last = out[out.length - 1];
    if (last && last.role === t.role) last.parts = [...last.parts, ...t.parts];
    else out.push({ role: t.role, parts: [...t.parts] });
  }
  return out;
}

/** Sichtbarer Text eines Gemini-Inhalts (ohne Funktionsaufrufe). */
function partsText(parts: GeminiPart[]): string {
  return parts.map((p) => (typeof p.text === "string" && !p.thought ? p.text : "")).join("").trim();
}

/** Gespräch laden: Anzeige-Nachrichten und Vorschläge. */
export async function loadConversation(conversationId: string): Promise<{ messages: ChatMessage[]; proposals: ChatProposal[] }> {
  if (!checkUuid(conversationId).ok) return { messages: [], proposals: [] };
  const supabase = await createClient();
  const [{ data: rows }, { data: acts }] = await Promise.all([
    supabase.from("ai_messages").select("id, role, display, content").eq("conversation_id", conversationId).order("id").limit(200),
    supabase.from("ai_actions").select("id, summary, status, result").eq("conversation_id", conversationId).order("created_at"),
  ]);
  const messages: ChatMessage[] = [];
  for (const r of rows ?? []) {
    const parts = r.content as GeminiPart[];
    if (parts.some((p) => p.functionResponse)) continue;
    const t = (r.display ?? "").trim();
    if (!t) continue;
    if (r.role === "user" && t.startsWith(NOTE_PREFIX)) messages.push({ id: String(r.id), role: "note", text: t.slice(NOTE_PREFIX.length) });
    else messages.push({ id: String(r.id), role: r.role === "user" ? "user" : "assistant", text: t });
  }
  return { messages, proposals: (acts ?? []).map((a) => toProposal(a)) };
}

function toProposal(a: { id: string; summary: string; status: string; result: unknown }): ChatProposal {
  const r = (a.result ?? {}) as { message?: string; link?: string; error?: string };
  return { id: a.id, summary: a.summary, status: a.status as ChatProposal["status"], message: r.message ?? r.error, link: r.link };
}

export async function listConversations(): Promise<{ id: string; title: string; updated_at: string }[]> {
  const user = await activeUser();
  if (!user) return [];
  const supabase = await createClient();
  const { data } = await supabase.from("ai_conversations").select("id, title, updated_at").eq("user_id", user.id).order("updated_at", { ascending: false }).limit(30);
  return data ?? [];
}

export async function deleteConversation(conversationId: string): Promise<void> {
  if (!checkUuid(conversationId).ok) return;
  const supabase = await createClient();
  await supabase.rpc("ai_delete_conversation", { p_id: conversationId });
}

export async function releaseAiLock(): Promise<void> {
  const supabase = await createClient();
  await supabase.rpc("ai_release_lock");
}

/**
 * Eine Frage an AK Info. Zählt als eine Anfrage (Tageslimit), belegt die
 * Ein-Personen-Sperre und erlaubt bis zu sechs Werkzeug-Runden.
 */
export async function askAkInfo(form: FormData): Promise<AskResult> {
  const user = await activeUser();
  const empty: AskResult = { ok: false, conversationId: null, messages: [], proposals: [] };
  if (!user) return { ...empty, error: "Nicht angemeldet.", errorKind: "other" };
  if (!can(user, "ai.use")) return { ...empty, error: "Dir fehlt das Recht, AK Info zu benutzen (ai.use).", errorKind: "other" };

  const question = text(form, "text").slice(0, 4000);
  const convRaw = text(form, "conversation_id");
  let conversationId = convRaw && checkUuid(convRaw).ok ? convRaw : null;
  const file = form.get("file");
  const attachment = file instanceof File && file.size > 0 ? file : null;
  if (!question && !attachment) return { ...empty, conversationId, error: "Bitte eine Frage eingeben.", errorKind: "other" };
  if (attachment && (!ATTACH_TYPES.includes(attachment.type) || attachment.size > 4 * 1024 * 1024)) {
    return { ...empty, conversationId, error: "Anhänge: Bild (JPG, PNG, WebP) oder PDF, höchstens 4 MB.", errorKind: "other" };
  }

  const supabase = await createClient();
  const { data: modeInfo } = await supabase.rpc("ai_mode");
  const mi = modeInfo as { mode: string; enabled: boolean } | null;
  if (mi && !mi.enabled) return { ...empty, conversationId, error: "AK Info ist derzeit ausgeschaltet.", errorKind: "off" };
  if (mi?.mode === "befehle") return askCommandMode(user, question, conversationId, Boolean(attachment));
  const { data: begin, error: beginError } = await supabase.rpc("ai_begin_request");
  if (beginError) {
    const { data: st } = await supabase.rpc("ai_status");
    return { ...empty, conversationId, error: beginError.message, errorKind: classifyAiError(beginError.message), status: st as AiStatus };
  }
  const b = begin as { usage_id: number; provider: string; model: string; name: string; instructions: string };
  const provider: ProviderKey = isProvider(b.provider) ? b.provider : "gemini";

  // Verlauf laden (letzte 40 Einträge, Anhänge sind darin nur als Hinweis gespeichert)
  const history: GeminiContent[] = [];
  if (conversationId) {
    const { data: rows } = await supabase.from("ai_messages").select("role, content").eq("conversation_id", conversationId).order("id", { ascending: false }).limit(40);
    for (const r of (rows ?? []).reverse()) history.push({ role: r.role as "user" | "model", parts: r.content as GeminiPart[] });
    while (history.length && (history[0].role !== "user" || history[0].parts.some((p) => p.functionResponse))) history.shift();
  }

  const userParts: GeminiPart[] = [];
  if (attachment) {
    const data = Buffer.from(await attachment.arrayBuffer()).toString("base64");
    userParts.push({ inlineData: { mimeType: attachment.type, data } });
  }
  userParts.push({ text: question || "Bitte beschreibe den Anhang." });
  const storedUserParts: GeminiPart[] = [{ text: `${attachment ? `[Anhang: ${attachment.name}] ` : ""}${question || "Bitte beschreibe den Anhang."}` }];

  const display = `${attachment ? `📎 ${attachment.name}\n` : ""}${question}`.trim();
  const { data: convId, error: saveErr } = await supabase.rpc("ai_save_message", { p_conversation: conversationId, p_role: "user", p_content: storedUserParts, p_display: display });
  if (saveErr) return { ...empty, conversationId, error: friendlyError(saveErr.message), errorKind: "other" };
  conversationId = convId as string;

  const contents: GeminiContent[] = mergeTurns([...history, { role: "user", parts: userParts }]);
  const tools = toolsFor(user);
  const system = systemPrompt({ name: b.name, user, instructions: b.instructions, now: new Date() });
  const newMessages: ChatMessage[] = [];
  const proposals: ChatProposal[] = [];
  let inTok = 0;
  let outTok = 0;

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const res = await generateWith({ provider, model: b.model, system, contents, tools: tools.map((t) => t.decl) });
    if (!res.ok) {
      await supabase.rpc("ai_finish_request", { p_usage: b.usage_id, p_ok: false, p_input: inTok, p_output: outTok, p_error: res.error, p_quota_exhausted: res.quotaExhausted });
      const { data: st } = await supabase.rpc("ai_status");
      return {
        ok: false, conversationId, messages: newMessages, proposals, status: st as AiStatus,
        error: res.quotaExhausted ? `Das KI-Kontingent bei ${providerInfo(provider).label} ist aufgebraucht. AK Info ist vorübergehend gesperrt.` : res.error,
        errorKind: res.quotaExhausted ? "quota" : "other",
      };
    }
    inTok += res.inputTokens;
    outTok += res.outputTokens;
    contents.push(res.content);
    const answer = partsText(res.content.parts);
    await supabase.rpc("ai_save_message", { p_conversation: conversationId, p_role: "model", p_content: res.content.parts, p_display: answer });
    if (answer) newMessages.push({ id: `m${round}`, role: "assistant", text: answer });

    const calls = res.content.parts.filter((p) => p.functionCall);
    if (!calls.length) break;

    const responses: GeminiPart[] = [];
    for (const part of calls) {
      const call = part.functionCall!;
      const tool = findTool(call.name);
      let response: Record<string, unknown>;
      if (!tool || (tool.permission && !can(user, tool.permission))) {
        response = { fehler: "Dieses Werkzeug steht dir nicht zur Verfügung." };
      } else if (tool.kind === "read") {
        try {
          response = { ergebnis: await tool.run(call.args ?? {}, { supabase, user }) };
        } catch (e) {
          response = { fehler: e instanceof Error ? e.message : String(e) };
        }
      } else {
        const prep = await tool.prepare(call.args ?? {}, { supabase, user });
        if (!prep.ok) {
          response = { fehler: prep.error };
        } else {
          const { data: actId, error } = await supabase.rpc("ai_propose_action", { p_conversation: conversationId, p_tool: tool.decl.name, p_args: prep.args, p_summary: prep.summary });
          if (error) response = { fehler: error.message };
          else {
            proposals.push({ id: actId as string, summary: prep.summary, status: "vorgeschlagen" });
            response = { status: "Vorschlag erstellt – wartet auf Bestätigung durch den Benutzer", vorschlag: prep.summary };
          }
        }
      }
      responses.push({ functionResponse: { name: call.name, response, ...(call.id ? { id: call.id } : {}) } });
    }
    contents.push({ role: "user", parts: responses });
    await supabase.rpc("ai_save_message", { p_conversation: conversationId, p_role: "user", p_content: responses, p_display: "" });
  }

  await supabase.rpc("ai_finish_request", { p_usage: b.usage_id, p_ok: true, p_input: inTok, p_output: outTok, p_error: null, p_quota_exhausted: false });
  const { data: st } = await supabase.rpc("ai_status");
  if (!newMessages.length && !proposals.length) newMessages.push({ id: "leer", role: "assistant", text: "Ich konnte dazu leider keine Antwort erzeugen. Bitte formuliere die Frage anders." });
  return { ok: true, conversationId, messages: newMessages, proposals, status: st as AiStatus };
}

/** Vorschlag bestätigen (ausführen) oder ablehnen. Läuft mit den Rechten des Benutzers. */
export async function decideProposal(actionId: string, accept: boolean): Promise<ChatProposal | { error: string }> {
  const user = await activeUser();
  if (!user) return { error: "Nicht angemeldet." };
  if (!checkUuid(actionId).ok) return { error: "Ungültige Aktion." };
  const supabase = await createClient();
  const { data: act } = await supabase.from("ai_actions").select("*").eq("id", actionId).eq("user_id", user.id).maybeSingle();
  if (!act || act.status !== "vorgeschlagen") return { error: "Dieser Vorschlag ist nicht mehr offen." };

  let status: "ausgefuehrt" | "abgelehnt" | "fehlgeschlagen" = "abgelehnt";
  let result: Record<string, unknown> = { message: "Abgelehnt – es wurde nichts geändert." };
  if (accept) {
    const tool = findTool(act.tool);
    if (!tool || tool.kind !== "write" || !can(user, tool.permission)) {
      status = "fehlgeschlagen";
      result = { error: "Dafür fehlt dir die Berechtigung." };
    } else {
      const r = await tool.execute(act.args as Record<string, unknown>, { supabase, user });
      status = r.ok ? "ausgefuehrt" : "fehlgeschlagen";
      result = r.ok ? { message: r.message, link: r.link } : { error: friendlyError(r.error) };
    }
  }
  const { data: decided, error } = await supabase.rpc("ai_decide_action", { p_action: actionId, p_status: status, p_result: result });
  if (error) return { error: friendlyError(error.message) };
  const note = status === "ausgefuehrt" ? `Bestätigt und ausgeführt: ${act.summary}` : status === "abgelehnt" ? `Abgelehnt: ${act.summary}` : `Fehlgeschlagen: ${act.summary} (${String(result.error)})`;
  if (act.conversation_id) {
    await supabase.rpc("ai_save_message", { p_conversation: act.conversation_id, p_role: "user", p_content: [{ text: NOTE_PREFIX + note }], p_display: NOTE_PREFIX + note });
  }
  const link = typeof result.link === "string" ? result.link : null;
  if (link) revalidatePath(link);
  return toProposal(decided as { id: string; summary: string; status: string; result: unknown });
}

// ---------------- Owner-Einstellungen ----------------

export async function saveAiSettings(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const name = text(form, "assistant_name");
  if (name.length < 2 || name.length > 40) return fail("Der Name braucht 2 bis 40 Zeichen.");
  const provider = text(form, "provider");
  if (!isProvider(provider)) return fail("Bitte einen KI-Anbieter wählen.");
  const model = text(form, "model") || providerInfo(provider).defaultModel;
  if (!isValidModel(model)) return fail("Bitte einen gültigen Modellnamen eingeben (aus der Liste des Anbieters).");
  const limit = Number(text(form, "daily_limit"));
  if (!Number.isInteger(limit) || limit < 0 || limit > 10000) return fail("Tageslimit: ganze Zahl von 0 bis 10000.");
  const lock = Number(text(form, "lock_minutes"));
  if (!Number.isInteger(lock) || lock < 1 || lock > 30) return fail("Sperrzeit: 1 bis 30 Minuten.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("ai_save_settings", {
    p_enabled: form.get("enabled") === "on", p_name: name, p_provider: provider, p_model: model, p_daily_limit: limit,
    p_instructions: text(form, "instructions").slice(0, 4000), p_lock_minutes: lock, p_clear_quota: form.get("clear_quota") === "on",
  });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/ki/einstellungen");
  return ok("KI-Einstellungen gespeichert.");
}

export async function setUserLimit(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const user = checkUuid(text(form, "user_id"));
  if (!user.ok) return fail("Bitte eine Person wählen.");
  const mode = text(form, "mode");
  const limit = Number(text(form, "limit") || "0");
  if (!["standard", "unbegrenzt", "zahl"].includes(mode)) return fail("Ungültige Auswahl.");
  if (mode === "zahl" && (!Number.isInteger(limit) || limit < 0 || limit > 10000)) return fail("Limit: ganze Zahl von 0 bis 10000.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("ai_set_user_limit", { p_user: user.value, p_mode: mode, p_limit: mode === "zahl" ? limit : null });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/ki/einstellungen");
  return ok("Limit gespeichert.");
}

export async function forceReleaseLock(): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("ai_force_release");
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/ki/einstellungen");
  return ok("Sperre aufgehoben.");
}

/** Befehlsmodus (ohne KI-Schlüssel): feste Befehle, kein Tageslimit und keine Sperre nötig. */
async function askCommandMode(user: CurrentUser, question: string, conversationId: string | null, hadAttachment: boolean): Promise<AskResult> {
  const supabase = await createClient();
  const { data: convId, error: saveErr } = await supabase.rpc("ai_save_message", { p_conversation: conversationId, p_role: "user", p_content: [{ text: question }], p_display: question });
  if (saveErr) return { ok: false, conversationId, messages: [], proposals: [], error: friendlyError(saveErr.message), errorKind: "other" };
  const conv = convId as string;
  const res = await runCommand(question, { supabase, user, now: new Date() });
  let text = hadAttachment ? `Anhänge kann ich im Befehlsmodus nicht auswerten – dafür braucht es eine echte KI.\n\n${res.text}` : res.text;
  const proposals: ChatProposal[] = [];
  let sound: AskResult["sound"];
  if (res.proposal) {
    const { data: actId, error } = await supabase.rpc("ai_propose_action", { p_conversation: conv, p_tool: res.proposal.tool, p_args: res.proposal.args, p_summary: res.proposal.summary });
    if (error) text = `Der Vorschlag konnte nicht gespeichert werden: ${friendlyError(error.message)}`;
    else proposals.push({ id: actId as string, summary: res.proposal.summary, status: "vorgeschlagen" });
  }
  if (res.sound) {
    const { data: code } = await supabase.rpc("signalpult_code");
    if (code) sound = { action: res.sound, code: code as string };
    else text = "Für die Fernbedienung ist noch kein Signalpult-Code eingetragen. Der Owner trägt ihn unter AK Info → Einstellungen ein (im Signalpult unter „Fernbedienung erlauben“).";
  }
  if (text) await supabase.rpc("ai_save_message", { p_conversation: conv, p_role: "model", p_content: [{ text }], p_display: text });
  const { data: st } = await supabase.rpc("ai_status");
  return { ok: true, conversationId: conv, messages: text ? [{ id: `c${Date.now()}`, role: "assistant", text }] : [], proposals, status: st as AiStatus, sound, mode: "befehle" };
}
