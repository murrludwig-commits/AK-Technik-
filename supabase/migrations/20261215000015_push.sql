-- Push-Meldungen aufs Handy (Web Push). Das Schlüsselpaar erzeugt die Edge Function „push-senden“ beim ersten Lauf;
-- der geheime Teil liegt nur verschlüsselt im Supabase Vault. Versand: sofort per Trigger und jede Minute als Nachlauf.

create extension if not exists pg_net with schema extensions;

create table public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  endpoint   text not null unique check (endpoint ~ '^https://'),
  p256dh     text not null,
  auth       text not null,
  user_agent text check (length(user_agent) <= 300),
  created_at timestamptz not null default now(),
  last_ok_at timestamptz
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.notifications add column push_sent_at timestamptz;
create index notifications_push_idx on public.notifications (created_at) where push_sent_at is null;

-- Öffentliche Konfiguration (öffentlicher Push-Schlüssel)
create table public.app_config (
  key   text primary key,
  value text not null
);
alter table public.app_config enable row level security;
revoke all on public.app_config from anon, authenticated;

-- Geheimnis für den Aufruf der Edge Function durch Zeitplan und Trigger (nur im Vault)
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'push_cron_secret', 'Aufruf von push-senden');

create function public.push_public_key() returns text
language sql stable security definer set search_path = ''
as $$ select value from public.app_config where key = 'vapid_public'; $$;

create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_ua text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  if p_endpoint !~ '^https://' or length(p_endpoint) > 1000 or length(p_p256dh) > 200 or length(p_auth) > 100 then raise exception 'Ungültiges Abonnement'; end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_ua, 300))
  on conflict (endpoint) do update set user_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent;
end;
$$;

create function public.delete_push_subscription(p_endpoint text) returns void
language sql security definer set search_path = ''
as $$ delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid(); $$;

-- ---- Nur für die Edge Function (service_role) ----
create function public.push_internal_config() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_cron_secret'),
    'public', (select value from public.app_config where key = 'vapid_public'),
    'private', (select decrypted_secret from vault.decrypted_secrets where name = 'vapid_private'));
$$;

create function public.push_store_keys(p_public text, p_private text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.app_config where key = 'vapid_public') then return; end if;
  perform vault.create_secret(p_private, 'vapid_private', 'Web-Push VAPID (privat)');
  insert into public.app_config (key, value) values ('vapid_public', p_public);
end;
$$;

-- Holt bis zu 300 noch nicht verschickte Meldungen (jünger als 1 Stunde) samt Geräten und markiert sie.
create function public.push_claim_batch() returns table (id uuid, title text, body text, link text, subs jsonb)
language sql security definer set search_path = ''
as $$
  with picked as (
    update public.notifications n set push_sent_at = now()
     where n.id in (select id from public.notifications where push_sent_at is null and created_at > now() - interval '1 hour'
                     order by created_at limit 300 for update skip locked)
    returning n.id, n.user_id, n.title, n.body, n.link
  )
  select p.id, p.title, p.body, p.link,
         coalesce((select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth))
                     from public.push_subscriptions s where s.user_id = p.user_id), '[]'::jsonb)
    from picked p;
$$;

create function public.push_result(p_endpoint text, p_ok boolean, p_gone boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_gone then delete from public.push_subscriptions where endpoint = p_endpoint;
  elsif p_ok then update public.push_subscriptions set last_ok_at = now() where endpoint = p_endpoint;
  end if;
end;
$$;

revoke all on function public.push_internal_config(), public.push_store_keys(text, text), public.push_claim_batch(), public.push_result(text, boolean, boolean)
  from public, anon, authenticated;
grant execute on function public.push_internal_config(), public.push_store_keys(text, text), public.push_claim_batch(), public.push_result(text, boolean, boolean)
  to service_role;

-- Aufruf der Edge Function (asynchron über pg_net)
create function public.push_kick() returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform net.http_post(
    url := 'https://bbayimkhresnlxmdvxky.supabase.co/functions/v1/push-senden',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_cron_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 20000);
end;
$$;
revoke all on function public.push_kick() from public, anon, authenticated;

-- Sofort nach neuen Meldungen (eine Anfrage pro Anweisung, nicht pro Zeile) – nur wenn jemand ein Gerät angemeldet hat
create function public.trg_push_kick() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.push_subscriptions limit 1) then perform public.push_kick(); end if;
  return null;
end;
$$;
create trigger notifications_push after insert on public.notifications
for each statement execute function public.trg_push_kick();

-- Nachlauf jede Minute (holt Verpasstes nach und erzeugt beim ersten Lauf die Schlüssel)
select cron.schedule('ak-push', '* * * * *', $$select public.push_kick()$$);

alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon;
revoke insert, update, delete, truncate on public.push_subscriptions from authenticated;
create policy "Eigene Geräte" on public.push_subscriptions for select to authenticated using (user_id = (select auth.uid()));

create or replace function public.health_check()
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('ok', true, 'db_time', now(), 'schema_version', '20261215000015');
$$;
