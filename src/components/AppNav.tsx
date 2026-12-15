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
  let ai: AiStatus | null = null;
  if (can(user, "ai.use") || can(user, "ai.manage")) {
    const supabase = await createClient();
    const { data } = await supabase.rpc("ai_status");
    ai = data as AiStatus | null;
  }
  return (
    <>
      <BottomNav permissions={[...user.permissions]} isOwner={user.isOwner} />
      {ai && ai.allowed && (ai.enabled || can(user, "ai.manage")) && <AkInfoBubble status={ai} isManager={can(user, "ai.manage")} />}
    </>
  );
}
