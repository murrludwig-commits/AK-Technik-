"use server";

import { revalidatePath } from "next/cache";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import type { CallInfo } from "@/lib/calls";
import { createClient } from "@/lib/supabase/server";
import { checkUuid, friendlyError, text } from "@/lib/validation";

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

export async function startCall(conversationId: string, video: boolean): Promise<Result<string>> {
  if (!checkUuid(conversationId).ok) return { ok: false, error: "Ungültiger Chat." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("call_start", { p_conv: conversationId, p_video: video });
  if (error) return { ok: false, error: friendlyError(error.message) };
  return { ok: true, data: data as string };
}

async function simple(fn: string, callId: string): Promise<Result<null>> {
  if (!checkUuid(callId).ok) return { ok: false, error: "Ungültiger Anruf." };
  const supabase = await createClient();
  const { error } = await supabase.rpc(fn, { p_call: callId });
  if (error) return { ok: false, error: friendlyError(error.message) };
  return { ok: true, data: null };
}

export async function joinCall(callId: string) { return simple("call_join", callId); }
export async function declineCall(callId: string) { return simple("call_decline", callId); }
export async function leaveCall(callId: string) {
  const r = await simple("call_leave", callId);
  revalidatePath("/anrufe");
  return r;
}

export async function getCallState(callId: string): Promise<Result<CallInfo>> {
  if (!checkUuid(callId).ok) return { ok: false, error: "Ungültiger Anruf." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("call_state", { p_call: callId });
  if (error) return { ok: false, error: friendlyError(error.message) };
  return { ok: true, data: data as CallInfo };
}

export async function setAvailability(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const status = text(form, "status");
  if (!["erreichbar", "beschaeftigt", "nicht_stoeren"].includes(status)) return fail("Bitte einen Status wählen.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("call_set_availability", { p_status: status });
  if (error) return fail(friendlyError(error.message));
  revalidatePath("/anrufe");
  return ok(status === "nicht_stoeren" ? "„Nicht stören“ ist an – Anrufe klingeln nicht, du siehst sie als verpasst." : "Status gespeichert.");
}
