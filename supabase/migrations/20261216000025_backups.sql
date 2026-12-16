-- Phase 10 (Teil 3): Backups.
-- Nächtliche und manuelle Sicherung aller App-Daten als komprimierte JSON-Datei im privaten Speicher „backups“,
-- automatische Prüfung jeder Sicherung, Verlauf, Download für den Owner und Wiederherstellung gelöschter Einträge.
-- Die Arbeit erledigt die Edge Function „backup“ (Dienstschlüssel); hier liegen Daten, Rechte und Zeitplan.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('backups', 'backups', false, 52428800, array['application/gzip', 'application/json'])
on conflict (id) do nothing;
-- Nur der Owner darf Sicherungen lesen (Download über signierte Links); schreiben/löschen nur der Dienst.
create policy "Backups lesen (Owner)" on storage.objects for select to authenticated
  using (bucket_id = 'backups' and public.is_owner());

create table public.backups (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  path        text unique,
  size_bytes  bigint,
  tables      int,
  rows_total  bigint,
  counts      jsonb not null default '{}'::jsonb,
  manual      boolean not null default false,
  created_by  uuid references public.profiles(id) on delete set null,
  verified    boolean not null default false,
  note        text,
  error       text
);
create index backups_time_idx on public.backups (created_at desc);
alter table public.backups enable row level security;
revoke all on public.backups from anon, authenticated;

insert into public.app_config (key, value) values ('backup_keep_auto', '14'), ('backup_keep_manual', '10')
on conflict (key) do nothing;

select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'backup_cron_secret', 'Aufruf der Backup-Funktion');

-- Tabellen, die gesichert werden (alle App-Tabellen außer Hilfstabellen ohne eigenen Wert)
create function public.backup_tables() returns setof text
language sql stable security definer set search_path = ''
as $$
  select c.relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r'
     and c.relname not in ('backups', 'privacy_purge', 'ai_lock')
   order by 1;
$$;
revoke all on function public.backup_tables() from public, anon, authenticated;

-- Tabellen, in die gelöschte Einträge zurückgeholt werden dürfen
-- (nicht: Konten (hängen an der Anmeldung), Protokolle (unveränderlich), Dateien (Inhalt liegt im Speicher), Systemzustand)
create function public.backup_restorable(p_table text) returns boolean
language sql immutable set search_path = ''
as $$
  select p_table not in ('profiles', 'audit_log', 'error_log', 'login_log', 'files', 'file_versions', 'system_state',
                         'retention_runs', 'privacy_purge', 'backups', 'app_config', 'ai_lock', 'push_subscriptions',
                         'deletion_requests', 'badge_tokens');
$$;

-- Komplette Sicherung als JSON (nur für den Dienst)
create function public.backup_export_internal() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare t text; v_rows jsonb; v_tables jsonb := '{}'::jsonb; v_counts jsonb := '{}'::jsonb;
begin
  for t in select public.backup_tables() loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x', t) into v_rows;
    v_tables := v_tables || jsonb_build_object(t, v_rows);
    v_counts := v_counts || jsonb_build_object(t, jsonb_array_length(v_rows));
  end loop;
  return jsonb_build_object(
    'format', 'ak-technik-backup', 'version', 1, 'erstellt', now(),
    'schema', (public.health_check() ->> 'schema_version'),
    'counts', v_counts, 'tables', v_tables,
    'dateien', (select coalesce(jsonb_agg(jsonb_build_object('bucket', bucket_id, 'pfad', name, 'bytes', (metadata ->> 'size')::bigint)), '[]'::jsonb)
                  from storage.objects where bucket_id <> 'backups'));
end;
$$;
revoke all on function public.backup_export_internal() from public, anon, authenticated;
grant execute on function public.backup_export_internal() to service_role;

create function public.backup_config() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'secret', (select decrypted_secret from vault.decrypted_secrets where name = 'backup_cron_secret'),
    'keep_auto', (select value::int from public.app_config where key = 'backup_keep_auto'),
    'keep_manual', (select value::int from public.app_config where key = 'backup_keep_manual'));
$$;
revoke all on function public.backup_config() from public, anon, authenticated;
grant execute on function public.backup_config() to service_role;

create function public.backup_record(p jsonb) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  insert into public.backups (path, size_bytes, tables, rows_total, counts, manual, created_by, verified, note, error)
  values (nullif(p ->> 'path', ''), (p ->> 'size')::bigint, (p ->> 'tables')::int, (p ->> 'rows')::bigint,
          coalesce(p -> 'counts', '{}'::jsonb), coalesce((p ->> 'manual')::boolean, false), nullif(p ->> 'by', '')::uuid,
          coalesce((p ->> 'verified')::boolean, false), left(p ->> 'note', 500), left(p ->> 'error', 500))
  returning id into v_id;
  insert into public.audit_log (actor_id, actor_type, action, entity_type, entity_id, after_data)
  values (nullif(p ->> 'by', '')::uuid, case when p ->> 'by' is null then 'system' else 'user' end,
          case when p ->> 'error' is null then 'backup.created' else 'backup.failed' end, 'backup', v_id::text,
          jsonb_build_object('manuell', coalesce((p ->> 'manual')::boolean, false), 'geprueft', coalesce((p ->> 'verified')::boolean, false),
                             'zeilen', (p ->> 'rows')::bigint, 'fehler', left(p ->> 'error', 200)));
  if p ->> 'error' is not null or not coalesce((p ->> 'verified')::boolean, false) then
    perform public.notify(array(select id from public.profiles where is_owner), 'system', 'Backup fehlgeschlagen',
      coalesce(left(p ->> 'error', 300), 'Die Prüfung der Sicherung ist fehlgeschlagen.'), '/system/backups');
  end if;
  return v_id;
end;
$$;
revoke all on function public.backup_record(jsonb) from public, anon, authenticated;
grant execute on function public.backup_record(jsonb) to service_role;

-- Alte Sicherungen, die gelöscht werden sollen (Pfade), und Eintrag entfernen
create function public.backup_prune() returns text[]
language plpgsql security definer set search_path = ''
as $$
declare v_paths text[];
begin
  with ranked as (
    select id, path, row_number() over (partition by manual order by created_at desc) rn, manual from public.backups where error is null
  ), gone as (
    delete from public.backups b using ranked r
     where b.id = r.id and r.rn > case when r.manual then (select value::int from public.app_config where key = 'backup_keep_manual')
                                       else (select value::int from public.app_config where key = 'backup_keep_auto') end
    returning b.path
  ) select coalesce(array_agg(path) filter (where path is not null), '{}') into v_paths from gone;
  delete from public.backups where error is not null and created_at < now() - interval '30 days';
  return v_paths;
end;
$$;
revoke all on function public.backup_prune() from public, anon, authenticated;
grant execute on function public.backup_prune() to service_role;

-- Gelöschte Einträge einer Tabelle aus einer Sicherung zurückholen (vorhandene bleiben unverändert)
create function public.backup_restore_rows(p_table text, p_rows jsonb, p_by uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_cols text; v_n int := 0; v_failed int := 0; r jsonb; v_one int;
begin
  if not public.backup_restorable(p_table) or p_table not in (select public.backup_tables()) then
    raise exception 'Diese Tabelle kann nicht wiederhergestellt werden';
  end if;
  select string_agg(format('%I', column_name), ', ' order by ordinal_position) into v_cols
    from information_schema.columns
   where table_schema = 'public' and table_name = p_table and is_generated = 'NEVER';
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    begin
      execute format('insert into public.%I (%s) overriding system value select %s from jsonb_populate_record(null::public.%I, $1) on conflict do nothing',
                     p_table, v_cols, v_cols, p_table) using r;
      get diagnostics v_one = row_count;
      v_n := v_n + v_one;
    exception when others then
      v_failed := v_failed + 1;
    end;
  end loop;
  insert into public.audit_log (actor_id, actor_type, action, entity_type, entity_id, after_data)
  values (p_by, 'user', 'backup.restored', 'table', p_table, jsonb_build_object('zurueckgeholt', v_n, 'fehlgeschlagen', v_failed));
  return jsonb_build_object('restored', v_n, 'failed', v_failed);
end;
$$;
revoke all on function public.backup_restore_rows(text, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.backup_restore_rows(text, jsonb, uuid) to service_role;

-- Übersicht für den Owner
create function public.backup_list() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_owner() then raise exception 'Backups verwaltet nur der Owner' using errcode = '42501'; end if;
  return jsonb_build_object(
    'backups', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'zeit', b.created_at, 'pfad', b.path, 'bytes', b.size_bytes,
                  'tabellen', b.tables, 'zeilen', b.rows_total, 'manuell', b.manual, 'geprueft', b.verified, 'hinweis', b.note,
                  'fehler', b.error, 'von', (select trim(p.first_name || ' ' || p.last_name) from public.profiles p where p.id = b.created_by))
                  order by b.created_at desc), '[]'::jsonb) from public.backups b),
    'tabellen', (select coalesce(jsonb_agg(t order by t), '[]'::jsonb) from public.backup_tables() t where public.backup_restorable(t)),
    'aufbewahren', jsonb_build_object('auto', (select value::int from public.app_config where key = 'backup_keep_auto'),
                                      'manuell', (select value::int from public.app_config where key = 'backup_keep_manual')),
    'zeitplan', (select jsonb_build_object('plan', schedule, 'aktiv', active) from cron.job where jobname = 'ak-backup'));
end;
$$;
revoke all on function public.backup_list() from public, anon;
grant execute on function public.backup_list() to authenticated;

create function public.backup_set_keep(p_auto int, p_manual int) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_owner() then raise exception 'Backups verwaltet nur der Owner' using errcode = '42501'; end if;
  if p_auto not between 3 and 60 or p_manual not between 1 and 30 then raise exception 'Bitte 3–60 automatische und 1–30 manuelle Sicherungen angeben'; end if;
  update public.app_config set value = p_auto::text where key = 'backup_keep_auto';
  update public.app_config set value = p_manual::text where key = 'backup_keep_manual';
  perform public.write_audit('backup.keep', 'backup', null, null, jsonb_build_object('automatisch', p_auto, 'manuell', p_manual), '{}'::jsonb);
end;
$$;
revoke all on function public.backup_set_keep(int, int) from public, anon;
grant execute on function public.backup_set_keep(int, int) to authenticated;

-- Nächtliche Sicherung um 2:47 Uhr (UTC-Zeitplan, also 3:47 Uhr im Winter / 4:47 Uhr im Sommer)
create function public.backup_kick() returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform net.http_post(
    url := 'https://awmckdjdxswcuavpbeoy.supabase.co/functions/v1/backup',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'backup_cron_secret')),
    body := '{"action":"create"}'::jsonb, timeout_milliseconds := 120000);
end;
$$;
revoke all on function public.backup_kick() from public, anon, authenticated;
select cron.schedule('ak-backup', '47 2 * * *', $$select public.backup_kick()$$);

create or replace function public.health_check() returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('ok', true, 'db_time', now(), 'schema_version', '20261216000025');
$$;
