import { getCurrentUser, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { AiStatus } from "@/lib/ai/types";
import { AkInfoBubble } from "./ai/AkInfoBubble";
import { BottomNav } from "./BottomNav";
import { LockScreen } from "./security/LockScreen";
import { IncomingCall } from "./calls/IncomingCall";
import { requireSupabaseConfig } from "@/lib/env";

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
  const [{ count }, { data: pin }] = await Promise.all([
    supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
    supabase.rpc("pin_status"),
  ]);
  const pinState = pin as { enabled: boolean; minutes: number } | null;
  return (
    <>
      <BottomNav permissions={[...user.permissions]} isOwner={user.isOwner} badges={{ chat: count ?? 0 }} />
      {pinState?.enabled && <LockScreen minutes={pinState.minutes} />}
      {can(user, "chat.use") && <IncomingCall me={user.id} supabaseUrl={requireSupabaseConfig().url} supabaseKey={requireSupabaseConfig().publishableKey} />}
      {ai && ai.allowed && (ai.enabled || can(user, "ai.manage")) && <AkInfoBubble status={ai} isManager={can(user, "ai.manage")} motion={user.profile.person_type === "schueler" ? "verspielt" : "dezent"} />}
    </>
  );
}
