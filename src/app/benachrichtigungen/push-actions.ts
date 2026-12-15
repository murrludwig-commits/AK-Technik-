"use server";

import { createClient } from "@/lib/supabase/server";
import { friendlyError } from "@/lib/validation";

export async function pushPublicKey(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("push_public_key");
  return (data as string | null) ?? null;
}

export async function savePushSubscription(sub: { endpoint: string; p256dh: string; auth: string; ua: string }): Promise<{ ok: boolean; error?: string }> {
  if (!/^https:\/\//.test(sub.endpoint)) return { ok: false, error: "Ungültiges Gerät." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_push_subscription", { p_endpoint: sub.endpoint, p_p256dh: sub.p256dh, p_auth: sub.auth, p_ua: sub.ua.slice(0, 300) });
  return error ? { ok: false, error: friendlyError(error.message) } : { ok: true };
}

export async function removePushSubscription(endpoint: string): Promise<void> {
  const supabase = await createClient();
  await supabase.rpc("delete_push_subscription", { p_endpoint: endpoint });
}
