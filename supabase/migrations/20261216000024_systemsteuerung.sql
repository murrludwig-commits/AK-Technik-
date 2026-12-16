-- Phase 10 (Teil 2): Owner-Systemsteuerung und Sicherheit.
-- Wartungs- und Notfallmodus, Funktionen an/aus (serverseitig in has_permission), Systemstatus,
-- Anmeldeprotokoll, aktive Sitzungen, Geräte abmelden (auch das eigene verlorene Gerät).

create table public.system_state (
  id                  boolean primary key default true check (id),
  maintenance         boolean not null default false,
  maintenance_message text not null default '' check (length(maintenance_message) <= 500),
  emergency           boolean not null default false,
  emergency_message   text not null default '' check (length(emergency_message) <= 500),
  updated_by          uuid references public.profiles(id) on delete set null,
  updated_at          timestamptz not null default now()
);
insert into public.system_state default values;

create table public.feature_flags (
  key         text primary key,
  label       text not null,
  description text not null default '',
  prefixes    text[] not null,       -- betroffene Rechte: genaue Schlüssel oder Präfixe mit Punkt am Ende
  enabled     boolean not null default true,
  sort        int not null default 100,
  updated_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now()
);
insert into public.feature_flags (key, label, description, prefixes, sort) values
  ('chat', 'Chat', 'Alle Chats und Sprachnachrichten', array['chat.'], 10),
  ('inventar', 'Inventar', 'Geräte, Lager, Ausleihe, Scannen', array['inventory.'], 20),
  ('auftraege', 'Aufträge', 'Aufträge und Veranstaltungen', array['orders.'], 30),
  ('kalender', 'Kalender', 'Termine und Kalender', array['calendar.'], 40),
  ('aufgaben', 'Aufgaben', 'Aufgaben und Teams', array['tasks.'], 50),
  ('dateien', 'Dateien', 'Cloud-Speicher und Anhänge', array['files.'], 60),
  ('vorlagen', 'Vorlagen', 'Vorlagenbibliothek', array['templates.'], 70),
  ('ausweise', 'Ausweis-Verwaltung', 'Ausweise ausstellen, sperren und prüfen', array['badges.'], 80),
  ('ki', 'AK Info (KI)', 'KI-Assistent und Soundboard-Steuerung', array['ai.use', 'sound.control'], 90),
  ('statistik', 'Statistiken', 'Auswertungen und Berichte', array['stats.'], 100);

create table public.login_log (
  id         bigint generated always as identity primary key,
  user_id    uuid not null,
  logged_at  timestamptz not null default now(),
  ip         text,
  user_agent text
);
create index login_log_user_idx on public.login_log (user_id, logged_at desc);
create index login_log_time_idx on public.login_log (logged_at desc);

-- Jede neue Sitzung = eine Anmeldung
create function public.trg_log_login() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.login_log (user_id, logged_at, ip, user_agent)
  values (new.user_id, coalesce(new.created_at, now()), host(new.ip), left(new.user_agent, 300));
  return new;
exception when others then
  return new;   -- Anmeldung nie wegen des Protokolls scheitern lassen
end;
$$;
create trigger sessions_login_log after insert on auth.sessions
for each row execute function public.trg_log_login();

-- Owner und Admins (Rolle „admin“) dürfen auch im Wartungs- und Notfallmodus arbeiten
create function public.is_system_admin(p_user uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select p.is_owner or r.key = 'admin' from public.profiles p left join public.roles r on r.id = p.role_id
                   where p.id = p_user and (p.is_owner or p.status = 'active')), false);
$$;
revoke all on function public.is_system_admin(uuid) from public, anon;

-- Sperrt ein Recht wegen Wartung, Notfall oder abgeschalteter Funktion (Owner ist nie betroffen)
create function public.system_blocked(p_user uuid, p_key text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select case
    when coalesce((select is_owner from public.profiles where id = p_user), false) then false
    when exists (select 1 from public.system_state s where s.maintenance or s.emergency) and not public.is_system_admin(p_user) then true
    else exists (select 1 from public.feature_flags f, unnest(f.prefixes) pre
                  where not f.enabled and (p_key = pre or (right(pre, 1) = '.' and left(p_key, length(pre)) = pre)))
  end;
$$;
revoke all on function public.system_blocked(uuid, text) from public, anon;

create or replace function public.has_permission(p_key text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select not public.system_blocked(auth.uid(), p_key) and coalesce((
    select case
      when pr.is_owner then true
      when pr.status <> 'active' then false
      else coalesce(
        (select o.granted from public.user_permission_overrides o
          where o.user_id = pr.id and o.permission_key = p_key
            and (o.expires_at is null or o.expires_at > now())),
        exists (select 1 from public.role_permissions rp
                 where rp.role_id = pr.role_id and rp.permission_key = p_key))
    end
    from public.profiles pr where pr.id = auth.uid()
  ), false);
$$;

create or replace function public.user_has_permission(p_user uuid, p_key text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select not public.system_blocked(p_user, p_key) and coalesce((
    select case
      when pr.is_owner then true
      when pr.status <> 'active' then false
      else coalesce(
        (select o.granted from public.user_permission_overrides o
          where o.user_id = pr.id and o.permission_key = p_key
            and (o.expires_at is null or o.expires_at > now())),
        exists (select 1 from public.role_permissions rp
                 where rp.role_id = pr.role_id and rp.permission_key = p_key))
    end
    from public.profiles pr where pr.id = p_user
  ), false);
$$;
revoke all on function public.user_has_permission(uuid, text) from public, anon, authenticated;

-- Zustand für alle (auch ohne Anmeldung: Wartungsseite)
create function public.system_state_public() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'maintenance', s.maintenance, 'maintenance_message', s.maintenance_message,
    'emergency', s.emergency, 'emergency_message', s.emergency_message,
    'since', s.updated_at,
    'blocked', case when auth.uid() is null then (s.maintenance or s.emergency)
                    else (s.maintenance or s.emergency) and not public.is_system_admin(auth.uid()) end,
    'disabled', (select coalesce(jsonb_agg(jsonb_build_object('key', f.key, 'label', f.label) order by f.sort), '[]'::jsonb)
                   from public.feature_flags f where not f.enabled))
  from public.system_state s;
$$;
revoke all on function public.system_state_public() from public;
grant execute on function public.system_state_public() to anon, authenticated;

create function public.set_system_mode(p_mode text, p_on boolean, p_message text) returns int
language plpgsql security definer set search_path = ''
as $$
declare v_n int := 0; v_msg text := left(trim(coalesce(p_message, '')), 500);
begin
  if not public.is_owner() then raise exception 'Nur der Owner kann Wartungs- und Notfallmodus schalten' using errcode = '42501'; end if;
  if p_mode = 'maintenance' then
    update public.system_state set maintenance = p_on, maintenance_message = case when p_on then v_msg else maintenance_message end,
           updated_by = auth.uid(), updated_at = now() where id;
  elsif p_mode = 'emergency' then
    update public.system_state set emergency = p_on, emergency_message = case when p_on then v_msg else emergency_message end,
           updated_by = auth.uid(), updated_at = now() where id;
    if p_on then
      -- Alle außer Owner und Admins sofort abmelden (Zugriffstoken laufen spätestens nach einer Stunde ab)
      delete from auth.sessions s where not public.is_system_admin(s.user_id);
      get diagnostics v_n = row_count;
    end if;
  else
    raise exception 'Unbekannter Modus';
  end if;
  perform public.write_audit('system.' || p_mode, 'system', null, null,
    jsonb_build_object('an', p_on, 'hinweis', v_msg, 'abgemeldete_sitzungen', v_n), '{}'::jsonb);
  if p_on then
    perform public.notify(array(select id from public.profiles p where public.is_system_admin(p.id)), 'system',
      case when p_mode = 'maintenance' then 'Wartungsmodus eingeschaltet' else 'NOTFALLMODUS eingeschaltet' end,
      coalesce(nullif(v_msg, ''), 'Nur Owner und Admins können die App nutzen.'), '/system/steuerung');
  end if;
  return v_n;
end;
$$;
revoke all on function public.set_system_mode(text, boolean, text) from public, anon;
grant execute on function public.set_system_mode(text, boolean, text) to authenticated;

create function public.set_feature(p_key text, p_enabled boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_owner() then raise exception 'Funktionen schaltet der Owner' using errcode = '42501'; end if;
  update public.feature_flags set enabled = p_enabled, updated_by = auth.uid(), updated_at = now() where key = p_key;
  if not found then raise exception 'Unbekannte Funktion'; end if;
  perform public.write_audit('system.feature', 'feature', p_key, null, jsonb_build_object('an', p_enabled), '{}'::jsonb);
end;
$$;
revoke all on function public.set_feature(text, boolean) from public, anon;
grant execute on function public.set_feature(text, boolean) to authenticated;

create function public.feature_list() returns table (key text, label text, description text, enabled boolean, updated_at timestamptz)
language sql stable security definer set search_path = ''
as $$ select key, label, description, enabled, updated_at from public.feature_flags where public.has_permission('system.view') order by sort; $$;
revoke all on function public.feature_list() from public, anon;
grant execute on function public.feature_list() to authenticated;

-- Systemstatus (echte Messwerte)
create function public.system_status() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.has_permission('system.view') then raise exception 'Keine Berechtigung (system.view)' using errcode = '42501'; end if;
  return jsonb_build_object(
    'zeit', now(),
    'schema', (public.health_check() ->> 'schema_version'),
    'db_bytes', pg_database_size(current_database()),
    'speicher', (select coalesce(jsonb_agg(jsonb_build_object('bucket', bucket_id, 'dateien', n, 'bytes', b) order by b desc), '[]'::jsonb)
                   from (select bucket_id, count(*) n, coalesce(sum((metadata ->> 'size')::bigint), 0) b from storage.objects group by 1) x),
    'speicher_limit_mb', (select value::int from public.app_config where key = 'storage_total_mb'),
    'konten', (select jsonb_object_agg(status, n) from (select status, count(*) n from public.profiles group by status) x),
    'sitzungen_aktiv', (select count(*) from auth.sessions where coalesce(refreshed_at, updated_at, created_at) > now() - interval '24 hours'),
    'nutzer_aktiv_24h', (select count(distinct user_id) from auth.sessions where coalesce(refreshed_at, updated_at, created_at) > now() - interval '24 hours'),
    'anmeldungen_24h', (select count(*) from public.login_log where logged_at > now() - interval '24 hours'),
    'fehler_24h', (select count(*) from public.error_log where occurred_at > now() - interval '24 hours'),
    'fehler', (select coalesce(jsonb_agg(jsonb_build_object('zeit', occurred_at, 'quelle', source, 'text', left(message, 300)) order by occurred_at desc), '[]'::jsonb)
                 from (select * from public.error_log order by occurred_at desc limit 10) e),
    'zeitplaene', (select coalesce(jsonb_agg(jsonb_build_object('name', j.jobname, 'plan', j.schedule, 'aktiv', j.active,
                     'letzter', (select jsonb_build_object('status', d.status, 'start', d.start_time, 'meldung', left(d.return_message, 200))
                                   from cron.job_run_details d where d.jobid = j.jobid order by d.start_time desc limit 1),
                     'fehler_24h', (select count(*) from cron.job_run_details d where d.jobid = j.jobid and d.status = 'failed'
                                      and d.start_time > now() - interval '24 hours')) order by j.jobname), '[]'::jsonb)
                     from cron.job j where j.jobname like 'ak-%'),
    'ki_heute', (select count(*) from public.ai_usage where created_at > date_trunc('day', now() at time zone 'Europe/Berlin') at time zone 'Europe/Berlin')
                + (select count(*) from public.audit_log where action = 'ai.device_answer'
                    and occurred_at > date_trunc('day', now() at time zone 'Europe/Berlin') at time zone 'Europe/Berlin'),
    'push_geraete', (select count(*) from public.push_subscriptions),
    'push_offen', (select count(*) from public.notifications where push_sent_at is null and created_at > now() - interval '1 hour'
                     and exists (select 1 from public.push_subscriptions s where s.user_id = notifications.user_id)),
    'offen', jsonb_build_object(
      'freigaben', (select count(*) from public.profiles where status = 'pending'),
      'loeschantraege', (select count(*) from public.deletion_requests where status = 'offen'),
      'ueberfaellige_ausleihen', (select count(*) from public.loans where returned_at is null and due_at < current_date)),
    'letzte_bereinigung', (select max(ran_at) from public.retention_runs));
end;
$$;
revoke all on function public.system_status() from public, anon;
grant execute on function public.system_status() to authenticated;

-- Sicherheitsübersicht
create function public.security_overview() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (public.has_permission('audit.view') or public.has_permission('users.manage')) then
    raise exception 'Keine Berechtigung (audit.view)' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'sitzungen', (select coalesce(jsonb_agg(jsonb_build_object('user_id', s.user_id, 'name', trim(p.first_name || ' ' || p.last_name),
                    'owner', p.is_owner, 'seit', s.created_at, 'aktiv', coalesce(s.refreshed_at, s.updated_at, s.created_at),
                    'geraet', left(s.user_agent, 200), 'ip', host(s.ip)) order by coalesce(s.refreshed_at, s.updated_at, s.created_at) desc), '[]'::jsonb)
                    from auth.sessions s join public.profiles p on p.id = s.user_id),
    'anmeldungen', (select coalesce(jsonb_agg(jsonb_build_object('zeit', l.logged_at, 'name', trim(p.first_name || ' ' || p.last_name),
                      'ip', l.ip, 'geraet', left(l.user_agent, 200)) order by l.logged_at desc), '[]'::jsonb)
                      from (select * from public.login_log order by logged_at desc limit 50) l left join public.profiles p on p.id = l.user_id),
    'warnungen', (select coalesce(jsonb_agg(w), '[]'::jsonb) from (
        select jsonb_build_object('art', 'viele_ips', 'name', trim(p.first_name || ' ' || p.last_name),
               'text', count(distinct l.ip) || ' verschiedene IP-Adressen in 24 Stunden') w
          from public.login_log l join public.profiles p on p.id = l.user_id
         where l.logged_at > now() - interval '24 hours' group by p.id, p.first_name, p.last_name having count(distinct l.ip) >= 4
        union all
        select jsonb_build_object('art', 'gesperrt_aktiv', 'name', trim(p.first_name || ' ' || p.last_name),
               'text', 'Konto ist gesperrt oder ehemalig, hat aber noch eine Sitzung')
          from public.profiles p where p.status in ('blocked', 'alumni') and not p.is_owner
           and exists (select 1 from auth.sessions s where s.user_id = p.id)
        union all
        select jsonb_build_object('art', 'ausweis', 'name', 'Ausweise', 'text', count(*) || ' ungültige Ausweis-Scans in 24 Stunden')
          from public.badge_scans where not valid and scanned_at > now() - interval '24 hours' having count(*) >= 5
      ) x),
    'rechteaenderungen', (select coalesce(jsonb_agg(jsonb_build_object('zeit', a.occurred_at, 'aktion', a.action,
                            'von', trim(p.first_name || ' ' || p.last_name), 'betrifft', a.entity_id) order by a.occurred_at desc), '[]'::jsonb)
                            from (select * from public.audit_log where action in ('user.role_change', 'user.permission_override', 'role.permission_change',
                                    'role.create', 'role.delete', 'system.maintenance', 'system.emergency', 'system.feature', 'security.signout')
                                    and occurred_at > now() - interval '30 days' order by occurred_at desc limit 30) a
                            left join public.profiles p on p.id = a.actor_id),
    'darf_abmelden', public.has_permission('users.manage'));
end;
$$;
revoke all on function public.security_overview() from public, anon;
grant execute on function public.security_overview() to authenticated;

-- Alle Sitzungen einer Person beenden (verlorenes Gerät, Missbrauch)
create function public.sign_out_user(p_user uuid) returns int
language plpgsql security definer set search_path = ''
as $$
declare v_n int;
begin
  if not public.has_permission('users.manage') then raise exception 'Keine Berechtigung (users.manage)' using errcode = '42501'; end if;
  if (select is_owner from public.profiles where id = p_user) and not public.is_owner() then
    raise exception 'Den Owner kann nur der Owner selbst abmelden' using errcode = '42501';
  end if;
  delete from auth.sessions where user_id = p_user;
  get diagnostics v_n = row_count;
  perform public.write_audit('security.signout', 'profile', p_user::text, null, jsonb_build_object('sitzungen', v_n), '{}'::jsonb);
  if p_user <> auth.uid() then
    perform public.notify(array[p_user], 'system', 'Du wurdest auf allen Geräten abgemeldet',
      'Ein Admin hat deine Sitzungen beendet. Melde dich neu an.', '/profil');
  end if;
  return v_n;
end;
$$;
revoke all on function public.sign_out_user(uuid) from public, anon;
grant execute on function public.sign_out_user(uuid) to authenticated;

-- Eigene Geräte (Sitzungen) ansehen und einzeln abmelden
create function public.my_sessions() returns table (id uuid, seit timestamptz, aktiv timestamptz, geraet text, ip text, aktuell boolean)
language sql stable security definer set search_path = ''
as $$
  select s.id, s.created_at, coalesce(s.refreshed_at, s.updated_at, s.created_at), left(s.user_agent, 200), host(s.ip),
         s.id::text = coalesce(auth.jwt() ->> 'session_id', '')
    from auth.sessions s where s.user_id = auth.uid()
   order by coalesce(s.refreshed_at, s.updated_at, s.created_at) desc;
$$;
revoke all on function public.my_sessions() from public, anon;
grant execute on function public.my_sessions() to authenticated;

create function public.sign_out_my_session(p_session uuid, p_all_others boolean) returns int
language plpgsql security definer set search_path = ''
as $$
declare v_n int;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  if p_all_others then
    delete from auth.sessions where user_id = auth.uid() and id::text <> coalesce(auth.jwt() ->> 'session_id', '');
  else
    delete from auth.sessions where user_id = auth.uid() and id = p_session;
  end if;
  get diagnostics v_n = row_count;
  perform public.write_audit('security.own_signout', 'profile', auth.uid()::text, null,
    jsonb_build_object('sitzungen', v_n, 'alle_anderen', p_all_others), '{}'::jsonb);
  return v_n;
end;
$$;
revoke all on function public.sign_out_my_session(uuid, boolean) from public, anon;
grant execute on function public.sign_out_my_session(uuid, boolean) to authenticated;

-- Aufbewahrung: Anmeldeprotokoll mit den übrigen Protokollen löschen
create or replace function public.apply_retention_internal(p_by uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r public.retention_rules; v_res jsonb := '{}'::jsonb; v_n int; u record; v_total int;
begin
  for r in select * from public.retention_rules where enabled order by sort loop
    v_n := 0;
    if r.key = 'badge_scans' then
      delete from public.badge_scans where scanned_at < now() - make_interval(days => r.days);
      get diagnostics v_n = row_count;
    elsif r.key = 'notifications' then
      delete from public.notifications where read_at is not null and created_at < now() - make_interval(days => r.days);
      get diagnostics v_n = row_count;
    elsif r.key = 'audit_log' then
      perform set_config('ak.retention', 'on', true);
      delete from public.audit_log where occurred_at < now() - make_interval(days => r.days);
      get diagnostics v_n = row_count;
      delete from public.error_log where occurred_at < now() - make_interval(days => r.days);
      get diagnostics v_total = row_count;
      v_n := v_n + v_total;
      delete from public.login_log where logged_at < now() - make_interval(days => r.days);
      get diagnostics v_total = row_count;
      v_n := v_n + v_total;
      perform set_config('ak.retention', 'off', true);
    elsif r.key = 'alumni' then
      for u in select id from public.profiles
                where status = 'alumni' and not is_owner and exit_date < current_date - r.days
                  and not (first_name = 'Gelöschtes' and last_name = 'Mitglied') loop
        perform public.anonymize_user(u.id, 'Aufbewahrungsfrist abgelaufen');
        v_n := v_n + 1;
      end loop;
    end if;
    v_res := v_res || jsonb_build_object(r.key, v_n);
  end loop;
  insert into public.retention_runs (ran_by, results) values (p_by, v_res);
  delete from public.retention_runs where ran_at < now() - interval '1 year';
  return v_res;
end;
$$;
revoke all on function public.apply_retention_internal(uuid) from public, anon, authenticated;

-- Anonymisierung entfernt auch das Anmeldeprotokoll der Person
create or replace function public.trg_anonymize_login_log() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.first_name = 'Gelöschtes' and new.last_name = 'Mitglied' and new.email is null and new.hidden_from_member_list
     and not (old.first_name = 'Gelöschtes' and old.last_name = 'Mitglied') then
    delete from public.login_log where user_id = new.id;
  end if;
  return new;
end;
$$;
create trigger profiles_anonymize_login_log after update on public.profiles
for each row execute function public.trg_anonymize_login_log();

alter table public.system_state enable row level security;
alter table public.feature_flags enable row level security;
alter table public.login_log enable row level security;
revoke all on public.system_state, public.feature_flags, public.login_log from anon, authenticated;

create or replace function public.health_check() returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('ok', true, 'db_time', now(), 'schema_version', '20261216000024');
$$;
