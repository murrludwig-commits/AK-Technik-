-- AK Technik Center – Phase 6 (Teil 1): Dateien und Cloud-Speicher (Konzept §17)
-- Bereiche: gemeinsam (ganzer AK), privat (nur Besitzer + Freigaben), team (Teammitglieder),
-- anhang (an Auftrag, Aufgabe, Gerät oder Termin – Rechte wie das Element).
-- Hochladen in zwei Schritten: Server legt die Version an (Quote geprüft), Browser lädt hoch,
-- Server prüft die ECHTE Größe im Speicher. UPDATE/DELETE immer mit WHERE.

insert into public.permissions (key, label, category, description, phase, sort) values
  ('files.use', 'Dateien verwenden', 'Dateien', 'Gemeinsame und eigene Dateien sehen, hochladen und teilen', 6, 490),
  ('files.manage', 'Dateien verwalten', 'Dateien', 'Gemeinsame Ordner verwalten, fremde Dateien im gemeinsamen Bereich ändern, Speichergrenzen festlegen', 6, 495);
insert into public.role_permissions (role_id, permission_key)
select r.id, p from public.roles r, unnest(array['files.use']) p where r.key in ('admin', 'mitarbeiter', 'mitglied');
insert into public.role_permissions (role_id, permission_key)
select r.id, 'files.manage' from public.roles r where r.key = 'admin';

insert into public.app_config (key, value) values
  ('file_quota_mb', '50'), ('file_max_mb', '10'), ('storage_total_mb', '1024')
on conflict (key) do nothing;

-- ===============================================================
-- Tabellen
-- ===============================================================
create table public.folders (
  id         uuid primary key default gen_random_uuid(),
  parent_id  uuid references public.folders(id) on delete cascade,
  name       text not null check (length(name) between 1 and 80 and name !~ '[/\\]'),
  scope      text not null check (scope in ('gemeinsam', 'privat', 'team')),
  owner_id   uuid references public.profiles(id) on delete cascade,   -- bei privat
  team_id    uuid references public.teams(id) on delete cascade,      -- bei team
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  check ((scope = 'privat') = (owner_id is not null)),
  check ((scope = 'team') = (team_id is not null))
);
create index folders_parent_idx on public.folders (parent_id);

create table public.files (
  id          uuid primary key default gen_random_uuid(),
  scope       text not null check (scope in ('gemeinsam', 'privat', 'team', 'anhang')),
  folder_id   uuid references public.folders(id) on delete set null,
  owner_id    uuid references public.profiles(id) on delete cascade,
  team_id     uuid references public.teams(id) on delete cascade,
  order_id    uuid references public.orders(id) on delete cascade,
  task_id     uuid references public.tasks(id) on delete cascade,
  item_id     uuid references public.items(id) on delete cascade,
  event_id    uuid references public.events(id) on delete cascade,
  name        text not null check (length(name) between 1 and 160 and name !~ '[/\\]'),
  description text not null default '' check (length(description) <= 1000),
  tags        text[] not null default '{}',
  mime        text,
  size_bytes  bigint not null default 0,
  current_version_id uuid,
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  check ((scope = 'privat') = (owner_id is not null)),
  check ((scope = 'team') = (team_id is not null)),
  check ((scope = 'anhang') = (num_nonnulls(order_id, task_id, item_id, event_id) = 1))
);
create index files_folder_idx on public.files (folder_id);
create index files_owner_idx on public.files (owner_id);
create index files_order_idx on public.files (order_id);
create index files_task_idx on public.files (task_id);
create index files_item_idx on public.files (item_id);
create index files_event_idx on public.files (event_id);
create index files_name_trgm on public.files (lower(name));

create table public.file_versions (
  id          uuid primary key default gen_random_uuid(),
  file_id     uuid not null references public.files(id) on delete cascade,
  version     int not null,
  path        text not null unique,
  size_bytes  bigint not null default 0,
  mime        text,
  status      text not null default 'ausstehend' check (status in ('ausstehend', 'aktiv', 'fehler')),
  uploaded_by uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (file_id, version)
);
alter table public.files add constraint files_current_version_fk foreign key (current_version_id) references public.file_versions(id) on delete set null;

create table public.file_shares (
  id          uuid primary key default gen_random_uuid(),
  file_id     uuid references public.files(id) on delete cascade,
  folder_id   uuid references public.folders(id) on delete cascade,
  user_id     uuid references public.profiles(id) on delete cascade,
  team_id     uuid references public.teams(id) on delete cascade,
  can_edit    boolean not null default false,
  expires_at  timestamptz,
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  check (num_nonnulls(file_id, folder_id) = 1),
  check (num_nonnulls(user_id, team_id) = 1)
);
create index file_shares_file_idx on public.file_shares (file_id);
create index file_shares_folder_idx on public.file_shares (folder_id);
create index file_shares_user_idx on public.file_shares (user_id);

create table public.file_favorites (
  user_id uuid not null references public.profiles(id) on delete cascade,
  file_id uuid not null references public.files(id) on delete cascade,
  primary key (user_id, file_id)
);

create table public.file_quotas (
  user_id  uuid primary key references public.profiles(id) on delete cascade,
  limit_mb int check (limit_mb between 0 and 100000)   -- null = unbegrenzt
);

create table public.file_history (
  id          bigint generated always as identity primary key,
  file_id     uuid not null references public.files(id) on delete cascade,
  occurred_at timestamptz not null default now(),
  actor_id    uuid references public.profiles(id) on delete set null,
  kind        text not null,
  data        jsonb not null default '{}'::jsonb
);
create index file_history_file_idx on public.file_history (file_id, occurred_at desc);

-- ===============================================================
-- Rechte
-- ===============================================================
create function public.is_team_member(p_team uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.team_members where team_id = p_team and user_id = p_user); $$;

-- Freigabe für mich (direkt oder über Team), auch über Ordner; nicht abgelaufen
create function public.file_shared_with_me(p_file uuid, p_folder uuid, p_edit boolean) returns boolean
language sql stable security definer set search_path = ''
as $$
  with recursive up as (
    select id, parent_id from public.folders where id = p_folder
    union all select f.id, f.parent_id from public.folders f join up on f.id = up.parent_id
  )
  select exists (
    select 1 from public.file_shares s
     where (s.file_id = p_file or s.folder_id in (select id from up))
       and (s.expires_at is null or s.expires_at > now())
       and (not p_edit or s.can_edit)
       and (s.user_id = auth.uid() or (s.team_id is not null and public.is_team_member(s.team_id, auth.uid()))));
$$;

create function public.can_read_file(p_file uuid) returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare f public.files;
begin
  if auth.uid() is null then return false; end if;
  select * into f from public.files where id = p_file;
  if not found then return false; end if;
  if f.created_by = auth.uid() and f.scope <> 'privat' then return true; end if;
  return case f.scope
    when 'privat' then f.owner_id = auth.uid() or public.file_shared_with_me(f.id, f.folder_id, false)
    when 'gemeinsam' then public.has_permission('files.use') or public.has_permission('files.manage') or public.file_shared_with_me(f.id, f.folder_id, false)
    when 'team' then public.is_team_member(f.team_id, auth.uid()) or public.has_permission('files.manage') or public.has_permission('tasks.manage') or public.file_shared_with_me(f.id, f.folder_id, false)
    when 'anhang' then
      (f.order_id is not null and (public.has_permission('orders.view') or public.has_permission('orders.edit')
         or exists (select 1 from public.orders o where o.id = f.order_id and o.lead_id = auth.uid())
         or exists (select 1 from public.order_members m where m.order_id = f.order_id and m.user_id = auth.uid())))
      or (f.task_id is not null and public.can_see_task(f.task_id))
      or (f.item_id is not null and public.has_permission('inventory.view'))
      or (f.event_id is not null and public.has_permission('calendar.view'))
    else false end;
end;
$$;

create function public.can_edit_file(p_file uuid) returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare f public.files;
begin
  if auth.uid() is null then return false; end if;
  select * into f from public.files where id = p_file;
  if not found then return false; end if;
  return case f.scope
    when 'privat' then f.owner_id = auth.uid() or public.file_shared_with_me(f.id, f.folder_id, true)
    when 'gemeinsam' then f.created_by = auth.uid() or public.has_permission('files.manage') or public.file_shared_with_me(f.id, f.folder_id, true)
    when 'team' then public.is_team_member(f.team_id, auth.uid()) or public.has_permission('files.manage') or public.has_permission('tasks.manage')
    when 'anhang' then f.created_by = auth.uid()
      or (f.order_id is not null and public.has_permission('orders.edit'))
      or (f.task_id is not null and (public.has_permission('tasks.manage') or public.is_task_assignee(f.task_id)))
      or (f.item_id is not null and public.has_permission('inventory.edit'))
      or (f.event_id is not null and public.has_permission('calendar.edit'))
    else false end;
end;
$$;

create function public.can_use_folder(p_folder uuid, p_edit boolean) returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare d public.folders;
begin
  if auth.uid() is null then return false; end if;
  select * into d from public.folders where id = p_folder;
  if not found or d.deleted_at is not null then return false; end if;
  return case d.scope
    when 'privat' then d.owner_id = auth.uid() or public.file_shared_with_me(null, d.id, p_edit)
    when 'gemeinsam' then case when p_edit then public.has_permission('files.use') or public.has_permission('files.manage')
                               else public.has_permission('files.use') or public.has_permission('files.manage') or public.file_shared_with_me(null, d.id, false) end
    when 'team' then public.is_team_member(d.team_id, auth.uid()) or public.has_permission('files.manage') or public.has_permission('tasks.manage')
    else false end;
end;
$$;

-- Darf ich an dieses Element etwas anhängen?
create function public.can_attach(p_order uuid, p_task uuid, p_item uuid, p_event uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select case
    when p_order is not null then public.has_permission('orders.edit')
      or exists (select 1 from public.orders o where o.id = p_order and o.lead_id = auth.uid())
      or exists (select 1 from public.order_members m where m.order_id = p_order and m.user_id = auth.uid())
    when p_task is not null then public.has_permission('tasks.manage') or public.is_task_assignee(p_task)
    when p_item is not null then public.has_permission('inventory.edit')
    when p_event is not null then public.has_permission('calendar.edit')
    else false end;
$$;

-- ===============================================================
-- Speicher und Grenzen
-- ===============================================================
create function public.file_limit_mb(p_user uuid) returns int
language sql stable security definer set search_path = ''
as $$
  select case
    when exists (select 1 from public.profiles p left join public.roles r on r.id = p.role_id
                  where p.id = p_user and (p.is_owner or r.key = 'admin')) then null
    when exists (select 1 from public.file_quotas q where q.user_id = p_user) then (select limit_mb from public.file_quotas where user_id = p_user)
    else (select value::int from public.app_config where key = 'file_quota_mb') end;
$$;

-- Persönlicher Verbrauch: alle aktiven Versionen eigener privater Dateien (auch im Papierkorb)
create function public.file_usage_bytes(p_user uuid) returns bigint
language sql stable security definer set search_path = ''
as $$
  select coalesce(sum(v.size_bytes), 0)::bigint from public.file_versions v join public.files f on f.id = v.file_id
   where f.scope = 'privat' and f.owner_id = p_user
     and (v.status = 'aktiv' or (v.status = 'ausstehend' and v.created_at > now() - interval '1 hour'));
$$;

create function public.storage_overview() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'mine_bytes', public.file_usage_bytes(auth.uid()),
    'mine_limit_mb', public.file_limit_mb(auth.uid()),
    'max_file_mb', (select value::int from public.app_config where key = 'file_max_mb'),
    'total_mb', (select value::int from public.app_config where key = 'storage_total_mb'),
    'used_bytes', case when public.has_permission('files.manage') or public.is_owner()
                       then (select coalesce(sum((metadata ->> 'size')::bigint), 0) from storage.objects) end,
    'by_bucket', case when public.has_permission('files.manage') or public.is_owner()
                      then (select jsonb_object_agg(bucket_id, b) from (select bucket_id, sum((metadata ->> 'size')::bigint) b from storage.objects group by 1) x) end
  );
$$;

create function public.file_quota_list() returns table (user_id uuid, name text, used_bytes bigint, limit_mb int, custom boolean)
language sql stable security definer set search_path = ''
as $$
  select p.id, trim(p.first_name || ' ' || p.last_name), public.file_usage_bytes(p.id), public.file_limit_mb(p.id),
         exists (select 1 from public.file_quotas q where q.user_id = p.id)
    from public.profiles p
   where (public.has_permission('files.manage') or public.is_owner()) and (p.status = 'active' or p.is_owner)
   order by 3 desc, 2;
$$;

create function public.set_file_quota(p_user uuid, p_limit_mb int, p_reset boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_owner() then raise exception 'Speichergrenzen legt der Owner fest' using errcode = '42501'; end if;
  if p_reset then delete from public.file_quotas where user_id = p_user;
  else
    insert into public.file_quotas (user_id, limit_mb) values (p_user, p_limit_mb)
    on conflict (user_id) do update set limit_mb = excluded.limit_mb;
  end if;
  perform public.write_audit('files.quota', 'profile', p_user::text, null, jsonb_build_object('limit_mb', p_limit_mb, 'standard', p_reset), '{}'::jsonb);
end;
$$;

create function public.log_file(p_file uuid, p_kind text, p_data jsonb) returns void
language sql security definer set search_path = ''
as $$ insert into public.file_history (file_id, actor_id, kind, data) values (p_file, auth.uid(), p_kind, coalesce(p_data, '{}'::jsonb)); $$;
revoke all on function public.log_file(uuid, text, jsonb) from public, anon, authenticated;

-- ===============================================================
-- Hochladen
-- ===============================================================
-- Neue Datei oder neue Version anlegen. p: { name, mime, size, scope, folder_id, team_id, order_id, task_id, item_id, event_id, description }
create function public.file_begin_upload(p_file uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  f public.files; v_scope text; v_size bigint := coalesce((p ->> 'size')::bigint, 0); v_max bigint; v_limit int;
  v_folder uuid := nullif(p ->> 'folder_id', '')::uuid; v_team uuid := nullif(p ->> 'team_id', '')::uuid;
  v_order uuid := nullif(p ->> 'order_id', '')::uuid; v_task uuid := nullif(p ->> 'task_id', '')::uuid;
  v_item uuid := nullif(p ->> 'item_id', '')::uuid; v_event uuid := nullif(p ->> 'event_id', '')::uuid;
  v_name text := trim(coalesce(p ->> 'name', '')); v_ver int; v_vid uuid; v_path text; d public.folders;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  v_max := (select value::bigint from public.app_config where key = 'file_max_mb') * 1048576;
  if v_size <= 0 then raise exception 'Leere Datei'; end if;
  if v_size > v_max then raise exception 'Die Datei ist größer als % MB', v_max / 1048576; end if;
  if length(v_name) < 1 or length(v_name) > 160 or v_name ~ '[/\\]' then raise exception 'Ungültiger Dateiname'; end if;

  if p_file is not null then
    select * into f from public.files where id = p_file for update;
    if not found or f.deleted_at is not null then raise exception 'Datei nicht gefunden'; end if;
    if not public.can_edit_file(p_file) then raise exception 'Keine Berechtigung für diese Datei' using errcode = '42501'; end if;
  else
    if v_order is not null or v_task is not null or v_item is not null or v_event is not null then
      if num_nonnulls(v_order, v_task, v_item, v_event) <> 1 then raise exception 'Ungültiger Anhang'; end if;
      if not public.can_attach(v_order, v_task, v_item, v_event) then raise exception 'Keine Berechtigung zum Anhängen' using errcode = '42501'; end if;
      v_scope := 'anhang'; v_folder := null; v_team := null;
    elsif v_folder is not null then
      select * into d from public.folders where id = v_folder;
      if not found or not public.can_use_folder(v_folder, true) then raise exception 'Keine Berechtigung für diesen Ordner' using errcode = '42501'; end if;
      v_scope := d.scope; v_team := d.team_id;
    else
      v_scope := coalesce(nullif(p ->> 'scope', ''), 'privat');
      if v_scope not in ('gemeinsam', 'privat', 'team') then raise exception 'Ungültiger Bereich'; end if;
      if v_scope = 'gemeinsam' and not (public.has_permission('files.use') or public.has_permission('files.manage')) then raise exception 'Keine Berechtigung (files.use)' using errcode = '42501'; end if;
      if v_scope = 'team' and not (v_team is not null and (public.is_team_member(v_team, auth.uid()) or public.has_permission('files.manage') or public.has_permission('tasks.manage'))) then
        raise exception 'Keine Berechtigung für dieses Team' using errcode = '42501';
      end if;
    end if;
    if v_scope = 'privat' and not (public.has_permission('files.use') or public.has_permission('files.manage')) then raise exception 'Keine Berechtigung (files.use)' using errcode = '42501'; end if;
    insert into public.files (scope, folder_id, owner_id, team_id, order_id, task_id, item_id, event_id, name, description, mime, created_by)
    values (v_scope, v_folder, case when v_scope = 'privat' then coalesce(d.owner_id, auth.uid()) end,
            case when v_scope = 'team' then v_team end, v_order, v_task, v_item, v_event, v_name,
            left(coalesce(p ->> 'description', ''), 1000), left(p ->> 'mime', 100), auth.uid())
    returning * into f;
  end if;

  -- Persönliche Grenze (gilt für private Dateien des Besitzers)
  if f.scope = 'privat' then
    v_limit := public.file_limit_mb(f.owner_id);
    if v_limit is not null and public.file_usage_bytes(f.owner_id) + v_size > v_limit::bigint * 1048576 then
      raise exception 'Dein Speicher ist voll (% MB). Lösche Dateien oder leere den Papierkorb.', v_limit;
    end if;
  end if;

  select coalesce(max(version), 0) + 1 into v_ver from public.file_versions where file_id = f.id;
  v_path := f.id::text || '/v' || v_ver || '-' || regexp_replace(left(v_name, 120), '[^A-Za-z0-9._-]+', '_', 'g');
  insert into public.file_versions (file_id, version, path, size_bytes, mime, uploaded_by)
  values (f.id, v_ver, v_path, v_size, left(p ->> 'mime', 100), auth.uid()) returning id into v_vid;
  return jsonb_build_object('file_id', f.id, 'version_id', v_vid, 'path', v_path, 'version', v_ver);
end;
$$;

-- Nach dem Hochladen: echte Größe prüfen, Version aktivieren
create function public.file_finish_upload(p_version uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v public.file_versions; f public.files; v_real bigint; v_max bigint; v_limit int;
begin
  select * into v from public.file_versions where id = p_version for update;
  if not found or v.uploaded_by is distinct from auth.uid() or v.status <> 'ausstehend' then raise exception 'Upload nicht gefunden'; end if;
  select (metadata ->> 'size')::bigint into v_real from storage.objects where bucket_id = 'files' and name = v.path;
  if v_real is null then
    update public.file_versions set status = 'fehler' where id = p_version;
    return jsonb_build_object('ok', false, 'error', 'Die Datei ist nicht im Speicher angekommen', 'path', v.path);
  end if;
  v_max := (select value::bigint from public.app_config where key = 'file_max_mb') * 1048576;
  select * into f from public.files where id = v.file_id for update;
  update public.file_versions set size_bytes = v_real where id = p_version;
  if v_real > v_max then
    update public.file_versions set status = 'fehler' where id = p_version;
    return jsonb_build_object('ok', false, 'error', 'Die Datei ist größer als erlaubt', 'path', v.path);
  end if;
  if f.scope = 'privat' then
    v_limit := public.file_limit_mb(f.owner_id);
    if v_limit is not null and public.file_usage_bytes(f.owner_id) > v_limit::bigint * 1048576 then
      update public.file_versions set status = 'fehler' where id = p_version;
      return jsonb_build_object('ok', false, 'error', 'Speichergrenze überschritten', 'path', v.path);
    end if;
  end if;
  update public.file_versions set status = 'aktiv' where id = p_version;
  update public.files set current_version_id = p_version, size_bytes = v_real, mime = coalesce(v.mime, mime), updated_at = now() where id = f.id;
  perform public.log_file(f.id, case when v.version = 1 then 'hochgeladen' else 'neue_version' end, jsonb_build_object('version', v.version, 'groesse', v_real));
  -- Leere Datei (Upload ganz fehlgeschlagen) nicht stehen lassen
  return jsonb_build_object('ok', true, 'file_id', f.id, 'size', v_real);
end;
$$;

-- Fehlgeschlagene/abgebrochene Uploads aufräumen (Pfade zum Löschen im Speicher)
create function public.file_abort_upload(p_version uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare v public.file_versions; v_path text;
begin
  select * into v from public.file_versions where id = p_version;
  if not found or v.uploaded_by is distinct from auth.uid() then return null; end if;
  v_path := v.path;
  delete from public.file_versions where id = p_version and status <> 'aktiv';
  delete from public.files where id = v.file_id and current_version_id is null
     and not exists (select 1 from public.file_versions where file_id = v.file_id);
  return v_path;
end;
$$;

-- ===============================================================
-- Verwalten
-- ===============================================================
create function public.assert_file_edit(p_file uuid) returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.can_edit_file(p_file) then raise exception 'Keine Berechtigung für diese Datei' using errcode = '42501'; end if;
end;
$$;

create function public.file_update(p_file uuid, p_name text, p_description text, p_tags text[]) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_name text := trim(coalesce(p_name, '')); v_old text;
begin
  perform public.assert_file_edit(p_file);
  if length(v_name) < 1 or length(v_name) > 160 or v_name ~ '[/\\]' then raise exception 'Ungültiger Dateiname'; end if;
  select name into v_old from public.files where id = p_file;
  update public.files set name = v_name, description = left(coalesce(p_description, ''), 1000),
         tags = (select coalesce(array_agg(distinct lower(left(trim(t), 30))), '{}') from unnest(coalesce(p_tags, '{}')) t where trim(t) <> ''),
         updated_at = now()
   where id = p_file;
  if v_old <> v_name then perform public.log_file(p_file, 'umbenannt', jsonb_build_object('von', v_old, 'nach', v_name)); end if;
end;
$$;

create function public.file_move(p_file uuid, p_folder uuid, p_scope text) returns void
language plpgsql security definer set search_path = ''
as $$
declare f public.files; d public.folders;
begin
  perform public.assert_file_edit(p_file);
  select * into f from public.files where id = p_file;
  if f.scope = 'anhang' then raise exception 'Anhänge bleiben beim Element'; end if;
  if p_folder is not null then
    if not public.can_use_folder(p_folder, true) then raise exception 'Keine Berechtigung für diesen Ordner' using errcode = '42501'; end if;
    select * into d from public.folders where id = p_folder;
    if d.scope = 'privat' and f.scope <> 'privat' and d.owner_id <> auth.uid() then raise exception 'Nur in eigene private Ordner'; end if;
    update public.files set folder_id = p_folder, scope = d.scope,
           owner_id = case when d.scope = 'privat' then d.owner_id end, team_id = case when d.scope = 'team' then d.team_id end, updated_at = now()
     where id = p_file;
  else
    if p_scope not in ('gemeinsam', 'privat') then raise exception 'Ungültiges Ziel'; end if;
    if p_scope = 'gemeinsam' and not (public.has_permission('files.use') or public.has_permission('files.manage')) then raise exception 'Keine Berechtigung (files.use)' using errcode = '42501'; end if;
    update public.files set folder_id = null, scope = p_scope, owner_id = case when p_scope = 'privat' then auth.uid() end, team_id = null, updated_at = now()
     where id = p_file;
  end if;
  perform public.log_file(p_file, 'verschoben', jsonb_build_object('ordner', p_folder, 'bereich', coalesce(d.scope, p_scope)));
end;
$$;

create function public.file_trash(p_file uuid, p_restore boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.assert_file_edit(p_file);
  update public.files set deleted_at = case when p_restore then null else now() end, updated_at = now() where id = p_file;
  perform public.log_file(p_file, case when p_restore then 'wiederhergestellt' else 'papierkorb' end, '{}'::jsonb);
end;
$$;

-- Endgültig löschen: liefert die Pfade, die der Server danach aus dem Speicher entfernt
create function public.file_purge(p_file uuid) returns text[]
language plpgsql security definer set search_path = ''
as $$
declare v_paths text[]; f public.files;
begin
  perform public.assert_file_edit(p_file);
  select * into f from public.files where id = p_file;
  if f.deleted_at is null then raise exception 'Nur Dateien im Papierkorb können endgültig gelöscht werden'; end if;
  select coalesce(array_agg(path), '{}') into v_paths from public.file_versions where file_id = p_file;
  perform public.write_audit('file.purge', 'file', p_file::text, jsonb_build_object('name', f.name, 'bereich', f.scope), null, '{}'::jsonb);
  delete from public.files where id = p_file;
  return v_paths;
end;
$$;

create function public.file_restore_version(p_version uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare v public.file_versions;
begin
  select * into v from public.file_versions where id = p_version and status = 'aktiv';
  if not found then raise exception 'Version nicht gefunden'; end if;
  perform public.assert_file_edit(v.file_id);
  update public.files set current_version_id = v.id, size_bytes = v.size_bytes, mime = coalesce(v.mime, mime), updated_at = now() where id = v.file_id;
  perform public.log_file(v.file_id, 'version_aktiviert', jsonb_build_object('version', v.version));
end;
$$;

create function public.file_favorite(p_file uuid, p_on boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.can_read_file(p_file) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  if p_on then insert into public.file_favorites values (auth.uid(), p_file) on conflict do nothing;
  else delete from public.file_favorites where user_id = auth.uid() and file_id = p_file; end if;
end;
$$;

-- Freigeben (nur wer bearbeiten darf; private Dateien nur der Besitzer)
create function public.file_share(p_file uuid, p_folder uuid, p_user uuid, p_team uuid, p_edit boolean, p_expires timestamptz) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; f public.files; d public.folders;
begin
  if num_nonnulls(p_file, p_folder) <> 1 or num_nonnulls(p_user, p_team) <> 1 then raise exception 'Ungültige Freigabe'; end if;
  if p_expires is not null and p_expires <= now() then raise exception 'Ablaufdatum liegt in der Vergangenheit'; end if;
  if p_file is not null then
    select * into f from public.files where id = p_file;
    if not found then raise exception 'Datei nicht gefunden'; end if;
    if f.scope = 'privat' and f.owner_id <> auth.uid() then raise exception 'Private Dateien gibt nur der Besitzer frei' using errcode = '42501'; end if;
    perform public.assert_file_edit(p_file);
  else
    select * into d from public.folders where id = p_folder;
    if not found or not public.can_use_folder(p_folder, true) or (d.scope = 'privat' and d.owner_id <> auth.uid()) then
      raise exception 'Keine Berechtigung für diesen Ordner' using errcode = '42501';
    end if;
  end if;
  insert into public.file_shares (file_id, folder_id, user_id, team_id, can_edit, expires_at, created_by)
  values (p_file, p_folder, p_user, p_team, coalesce(p_edit, false), p_expires, auth.uid()) returning id into v_id;
  if p_file is not null then perform public.log_file(p_file, 'freigegeben', jsonb_build_object('person', p_user, 'team', p_team, 'bearbeiten', p_edit, 'bis', p_expires)); end if;
  if p_user is not null then
    perform public.notify(array[p_user], 'nachricht', 'Mit dir geteilt: ' || coalesce(f.name, d.name), case when p_edit then 'Du darfst bearbeiten.' else 'Nur ansehen.' end,
                          case when p_file is not null then '/dateien/datei/' || p_file else '/dateien?ordner=' || p_folder end);
  end if;
  return v_id;
end;
$$;

create function public.file_unshare(p_share uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare s public.file_shares;
begin
  select * into s from public.file_shares where id = p_share;
  if not found then raise exception 'Freigabe nicht gefunden'; end if;
  if not (s.created_by = auth.uid() or (s.file_id is not null and public.can_edit_file(s.file_id))
          or (s.folder_id is not null and public.can_use_folder(s.folder_id, true))) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  delete from public.file_shares where id = p_share;
  if s.file_id is not null then perform public.log_file(s.file_id, 'freigabe_entfernt', '{}'::jsonb); end if;
end;
$$;

-- Ordner
create function public.folder_save(p_id uuid, p_parent uuid, p_name text, p_scope text, p_team uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_name text := trim(coalesce(p_name, '')); par public.folders; d public.folders;
begin
  if length(v_name) < 1 or length(v_name) > 80 or v_name ~ '[/\\]' then raise exception 'Ungültiger Ordnername'; end if;
  if p_id is not null then
    select * into d from public.folders where id = p_id;
    if not found then raise exception 'Ordner nicht gefunden'; end if;
    if not (public.can_use_folder(p_id, true) and (d.scope <> 'gemeinsam' or d.created_by = auth.uid() or public.has_permission('files.manage'))) then
      raise exception 'Keine Berechtigung für diesen Ordner' using errcode = '42501';
    end if;
    update public.folders set name = v_name where id = p_id;
    return p_id;
  end if;
  if p_parent is not null then
    select * into par from public.folders where id = p_parent;
    if not found or not public.can_use_folder(p_parent, true) then raise exception 'Keine Berechtigung für diesen Ordner' using errcode = '42501'; end if;
    insert into public.folders (parent_id, name, scope, owner_id, team_id, created_by)
    values (p_parent, v_name, par.scope, par.owner_id, par.team_id, auth.uid()) returning id into v_id;
  else
    if p_scope not in ('gemeinsam', 'privat', 'team') then raise exception 'Ungültiger Bereich'; end if;
    if p_scope = 'gemeinsam' and not (public.has_permission('files.use') or public.has_permission('files.manage')) then raise exception 'Keine Berechtigung (files.use)' using errcode = '42501'; end if;
    if p_scope = 'privat' and not (public.has_permission('files.use') or public.has_permission('files.manage')) then raise exception 'Keine Berechtigung (files.use)' using errcode = '42501'; end if;
    if p_scope = 'team' and not (p_team is not null and (public.is_team_member(p_team, auth.uid()) or public.has_permission('files.manage') or public.has_permission('tasks.manage'))) then
      raise exception 'Keine Berechtigung für dieses Team' using errcode = '42501';
    end if;
    insert into public.folders (name, scope, owner_id, team_id, created_by)
    values (v_name, p_scope, case when p_scope = 'privat' then auth.uid() end, case when p_scope = 'team' then p_team end, auth.uid())
    returning id into v_id;
  end if;
  return v_id;
end;
$$;

-- Ordner in den Papierkorb: Ordner samt Unterordnern ausblenden, enthaltene Dateien in den Papierkorb
create function public.folder_trash(p_id uuid) returns int
language plpgsql security definer set search_path = ''
as $$
declare d public.folders; v_n int;
begin
  select * into d from public.folders where id = p_id;
  if not found then raise exception 'Ordner nicht gefunden'; end if;
  if not (public.can_use_folder(p_id, true) and (d.scope <> 'gemeinsam' or d.created_by = auth.uid() or public.has_permission('files.manage'))) then
    raise exception 'Keine Berechtigung für diesen Ordner' using errcode = '42501';
  end if;
  with recursive sub as (select id from public.folders where id = p_id union all select f.id from public.folders f join sub on f.parent_id = sub.id)
  update public.files set deleted_at = now(), folder_id = null where folder_id in (select id from sub) and deleted_at is null;
  get diagnostics v_n = row_count;
  with recursive sub as (select id from public.folders where id = p_id union all select f.id from public.folders f join sub on f.parent_id = sub.id)
  update public.folders set deleted_at = now() where id in (select id from sub);
  return v_n;
end;
$$;

-- ===============================================================
-- Speicher-Bucket und Zugriffsregeln
-- ===============================================================
insert into storage.buckets (id, name, public, file_size_limit)
values ('files', 'files', false, 10485760)
on conflict (id) do nothing;

create function public.file_id_from_path(p_name text) returns uuid
language sql immutable set search_path = ''
as $$ select case when (storage.foldername(p_name))[1] ~ '^[0-9a-f-]{36}$' then (storage.foldername(p_name))[1]::uuid end; $$;

create policy "Dateien lesen" on storage.objects for select to authenticated
  using (bucket_id = 'files' and public.can_read_file(public.file_id_from_path(name)));
create policy "Dateien hochladen" on storage.objects for insert to authenticated
  with check (bucket_id = 'files' and exists (select 1 from public.file_versions v
                where v.path = name and v.status = 'ausstehend' and v.uploaded_by = (select auth.uid())));
create policy "Dateien löschen" on storage.objects for delete to authenticated
  using (bucket_id = 'files' and (
    public.can_edit_file(public.file_id_from_path(name))
    or not exists (select 1 from public.files where id = public.file_id_from_path(name))   -- Reste gelöschter Dateien
    or exists (select 1 from public.file_versions v where v.path = name and v.status = 'fehler' and v.uploaded_by = (select auth.uid()))));

-- ===============================================================
-- Row Level Security
-- ===============================================================
alter table public.folders enable row level security;
alter table public.files enable row level security;
alter table public.file_versions enable row level security;
alter table public.file_shares enable row level security;
alter table public.file_favorites enable row level security;
alter table public.file_quotas enable row level security;
alter table public.file_history enable row level security;

revoke all on public.folders, public.files, public.file_versions, public.file_shares, public.file_favorites, public.file_quotas, public.file_history from anon;
revoke insert, update, delete, truncate on public.folders, public.files, public.file_versions, public.file_shares, public.file_favorites, public.file_quotas, public.file_history from authenticated;

create policy "Ordner lesen" on public.folders for select to authenticated using (public.can_use_folder(id, false));
create policy "Dateien lesen" on public.files for select to authenticated using (public.can_read_file(id));
create policy "Versionen lesen" on public.file_versions for select to authenticated using (public.can_read_file(file_id));
create policy "Freigaben lesen" on public.file_shares for select to authenticated
  using (user_id = (select auth.uid()) or created_by = (select auth.uid())
         or (file_id is not null and public.can_edit_file(file_id)) or (folder_id is not null and public.can_use_folder(folder_id, true)));
create policy "Eigene Favoriten" on public.file_favorites for select to authenticated using (user_id = (select auth.uid()));
create policy "Grenzen lesen" on public.file_quotas for select to authenticated using (user_id = (select auth.uid()) or public.is_owner() or public.has_permission('files.manage'));
create policy "Verlauf lesen" on public.file_history for select to authenticated using (public.can_read_file(file_id));

revoke all on function public.can_read_file(uuid), public.can_edit_file(uuid), public.file_shared_with_me(uuid, uuid, boolean),
  public.file_usage_bytes(uuid), public.file_limit_mb(uuid), public.is_team_member(uuid, uuid) from anon;

create or replace function public.health_check()
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('ok', true, 'db_time', now(), 'schema_version', '20261215000016');
$$;
