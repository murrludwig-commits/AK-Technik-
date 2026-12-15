import { getCurrentUser, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { AiStatus } from "@/lib/ai/types";
import { AkInfoBubble } from "./ai/AkInfoBubble";
import { BottomNav } from "./BottomNav";

/** Navigation und KI-Sprechblase nur für angemeldete, aktive Benutzer. */
export async function AppNav() {
  const user = await getCurrentUser();
  if (!user) return null;
  if (!user.isOwner && user.profile.status !== "active") return null;
  const supabase = await createClient();
  let ai: AiStatus | null = null;
  if (can(user, "ai.use") || can(user, "ai.manage")) {
    const { data } = await supabase.rpc("ai_status");
    ai = data as AiStatus | null;
  }
  // Ungelesene Benachrichtigungen (Nachrichten, Erwähnungen, Aufgaben …) als Zahl am Chat-Symbol.
  const { count } = await supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null);
  return (
    <>
      <BottomNav permissions={[...user.permissions]} isOwner={user.isOwner} badges={{ chat: count ?? 0 }} />
      {ai && ai.allowed && (ai.enabled || can(user, "ai.manage")) && <AkInfoBubble status={ai} isManager={can(user, "ai.manage")} />}
    </>
  );
}
