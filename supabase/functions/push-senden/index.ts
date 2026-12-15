// Edge Function „push-senden“: verschickt neue Benachrichtigungen als Web Push an angemeldete Geräte.
// Aufruf nur durch Datenbank-Zeitplan/Trigger (Header x-cron-secret aus dem Vault).
// Erzeugt beim ersten Lauf das VAPID-Schlüsselpaar; der private Schlüssel bleibt im Supabase Vault.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "jsr:@supabase/supabase-js@2";

const SUBJECT = "https://github.com/murrludwig-commits/AK-Technik-";

Deno.serve(async (req: Request) => {
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: cfg, error } = await sb.rpc("push_internal_config");
  if (error || !cfg) return new Response(JSON.stringify({ error: "config" }), { status: 500 });
  if (!cfg.secret || req.headers.get("x-cron-secret") !== cfg.secret) return new Response("forbidden", { status: 403 });

  let pub: string | null = cfg.public;
  let priv: string | null = cfg.private;
  if (!pub || !priv) {
    const keys = webpush.generateVAPIDKeys();
    await sb.rpc("push_store_keys", { p_public: keys.publicKey, p_private: keys.privateKey });
    const again = await sb.rpc("push_internal_config");
    pub = again.data?.public ?? null;
    priv = again.data?.private ?? null;
    if (!pub || !priv) return new Response(JSON.stringify({ error: "keys" }), { status: 500 });
  }
  webpush.setVapidDetails(SUBJECT, pub, priv);

  const { data: batch, error: e2 } = await sb.rpc("push_claim_batch");
  if (e2) return new Response(JSON.stringify({ error: e2.message }), { status: 500 });
  let sent = 0, failed = 0;
  for (const n of batch ?? []) {
    const payload = JSON.stringify({ title: n.title, body: n.body ?? "", link: n.link ?? "/benachrichtigungen", tag: n.id });
    for (const s of (n.subs ?? []) as { endpoint: string; p256dh: string; auth: string }[]) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600, urgency: "high" });
        sent++;
        await sb.rpc("push_result", { p_endpoint: s.endpoint, p_ok: true, p_gone: false });
      } catch (err) {
        failed++;
        const code = (err as { statusCode?: number }).statusCode ?? 0;
        await sb.rpc("push_result", { p_endpoint: s.endpoint, p_ok: false, p_gone: code === 404 || code === 410 });
      }
    }
  }
  return new Response(JSON.stringify({ notifications: batch?.length ?? 0, sent, failed }), { headers: { "Content-Type": "application/json" } });
});
