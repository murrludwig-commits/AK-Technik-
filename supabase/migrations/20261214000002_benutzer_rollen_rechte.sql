-- AK Technik Center – Phase 1a: Benutzer, Rollen, Rechte, Einladungen, Mitgliedschaft
-- Grundsatz: Tabellen sind für Clients nur lesbar (RLS). Jede Änderung läuft über
-- SECURITY-DEFINER-Funktionen, die Rechte prüfen und ins audit_log schreiben.

create extension if not exists pgcrypto with schema extensions;

-- ===============================================================
-- Tabellen
-- ===============================================================

create table public.roles (
  id          uuid primary key default gen_random_uuid(),
  key         text not null unique check (key ~ '^[a-z0-9_-]{2,40}$'),
  name        text not null check (length(name) between 2 and 60),
  description text not null default '',
  is_system   boolean not null default false,
  sort        int not null default 100,
  created_at  timestamptz not null default now()
);

create table public.permissions (
  key         text primary key,
  label       text not null,
  category    text not null,
  description text not null default '',
  phase       int not null,          -- ab welcher Fahrplan-Phase das Recht wirkt
  sort        int not null default 100
);

create table public.role_permissions (
  role_id        uuid not null references public.roles(id) on delete cascade,
  permission_key text not null references public.permissions(key) on delete cascade,
  primary key (role_id, permission_key)
);

create sequence public.member_number_seq start 1;

create table public.profiles (
  id                       uuid primary key references auth.users(id) on delete cascade,
  email                    text,
  first_name               text not null default '',
  last_name                text not null default '',
  role_id                  uuid references public.roles(id),
  status                   text not null default 'pending'
                           check (status in ('pending', 'active', 'blocked', 'alumni')),
  class_level              int check (class_level between 1 and 13),
  class_label              text check (length(class_label) <= 10),
  graduation_year          int check (graduation_year between 2000 and 2100),
  membership_extended_until date,
  entry_date               date not null default current_date,
  exit_date                date,
  member_number            text not null unique
                           default ('AKT-' || lpad(nextval('public.member_number_seq')::text, 4, '0')),
  phone                    text check (length(phone) <= 40),
  phone_visible            boolean not null default false,
  area                     text check (length(area) <= 80),   -- Aufgabenbereich
  is_owner                 boolean not null default false,
  hidden_from_member_list  boolean not null default false,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);

-- Es gibt höchstens einen Owner.
create unique index profiles_single_owner on public.profiles ((true)) where is_owner;
create index profiles_status_idx on public.profiles (status);
create index profiles_role_idx on public.profiles (role_id);

create table public.user_permission_overrides (
  user_id        uuid not null references public.profiles(id) on delete cascade,
  permission_key text not null references public.permissions(key) on delete cascade,
  granted        boolean not null,             -- true = zusätzlich erlaubt, false = entzogen
  expires_at     timestamptz,                  -- zeitlich begrenzte Rechte
  created_by     uuid references public.profiles(id),
  created_at     timestamptz not null default now(),
  primary key (user_id, permission_key)
);

create table public.invitations (
  id          uuid primary key default gen_random_uuid(),
  token_hash  text not null unique,            -- nur der SHA-256-Hash wird gespeichert
  role_id     uuid not null references public.roles(id),
  email       text,
  note        text check (length(note) <= 200),
  created_by  uuid references public.profiles(id),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  used_at     timestamptz,
  used_by     uuid references public.profiles(id),
  revoked_at  timestamptz
);

-- ===============================================================
-- Stammdaten: Rechte und Standardrollen
-- ===============================================================

insert into public.permissions (key, label, category, description, phase, sort) values
  ('users.view',      'Benutzer ansehen',            'Benutzer', 'Benutzerliste und Profile einsehen', 1, 10),
  ('users.manage',    'Benutzer verwalten',          'Benutzer', 'Bearbeiten, freigeben, sperren, archivieren, Rollen zuweisen', 1, 20),
  ('users.invite',    'Benutzer einladen',           'Benutzer', 'Einladungslinks und QR-Einladungen erstellen', 1, 30),
  ('roles.manage',    'Rollen und Rechte verwalten', 'Benutzer', 'Rollen anlegen, Rechte vergeben, individuelle Rechte', 1, 40),
  ('audit.view',      'Protokolle ansehen',          'System',   'Änderungs- und Administrationsprotokoll', 1, 50),
  ('system.view',     'Systemstatus ansehen',        'System',   'Systemstatus und Fehlerprotokoll', 1, 60),
  ('settings.edit',   'Einstellungen bearbeiten',    'System',   'Systemweite Einstellungen', 10, 70),
  ('inventory.view',  'Inventar ansehen',            'Inventar', '', 2, 100),
  ('inventory.edit',  'Inventar bearbeiten',         'Inventar', '', 2, 110),
  ('orders.create',   'Aufträge erstellen',          'Aufträge', '', 3, 200),
  ('orders.edit',     'Aufträge bearbeiten',         'Aufträge', '', 3, 210),
  ('tasks.manage',    'Aufgaben verwalten',          'Aufgaben', '', 4, 300),
  ('messages.manage', 'Nachrichten verwalten',       'Kommunikation', '', 5, 400),
  ('templates.manage','Vorlagen verwalten',          'Dateien',  '', 6, 500),
  ('badges.manage',   'Ausweise erstellen',          'Ausweise', '', 7, 600),
  ('ai.use',          'KI verwenden',                'KI',       '', 8, 700),
  ('stats.view',      'Statistiken ansehen',         'Statistik','', 9, 800);

insert into public.roles (key, name, description, is_system, sort) values
  ('owner',       'Owner',               'Dauerhafter Hauptverantwortlicher – immer alle Rechte', true, 1),
  ('admin',       'Administrator',       'Verwaltungsrechte nach Festlegung des Owners', true, 2),
  ('mitarbeiter', 'Mitarbeiter',         'Aktive Technik-Mitarbeit', true, 3),
  ('mitglied',    'Mitglied',            'Mitglied des AK Technik', true, 4),
  ('ehemalig',    'Ehemaliges Mitglied', 'Nach Austritt archiviert', true, 5),
  ('besucher',    'Besucher',            'Eingeschränkter Zugang', true, 6);

insert into public.role_permissions (role_id, permission_key)
select r.id, p.key from public.roles r, public.permissions p
where (r.key = 'admin' and p.key in ('users.view','users.manage','users.invite','audit.view','system.view',
                                     'inventory.view','inventory.edit','orders.create','orders.edit',
                                     'tasks.manage','messages.manage','templates.manage','badges.manage',
                                     'ai.use','stats.view'))
   or (r.key = 'mitarbeiter' and p.key in ('inventory.view','inventory.edit','orders.create','orders.edit',
                                           'tasks.manage','ai.use','stats.view'))
   or (r.key = 'mitglied' and p.key in ('inventory.view','ai.use','stats.view'))
   or (r.key = 'besucher' and p.key in ('stats.view'));

-- ===============================================================
-- Hilfsfunktionen
-- ===============================================================

-- Protokolleintrag mit dem aktuellen Benutzer als Akteur.
create function public.write_audit(
  p_action text, p_entity_type text, p_entity_id text,
  p_before jsonb default null, p_after jsonb default null, p_meta jsonb default '{}'::jsonb
) returns void
language sql security definer set search_path = ''
as $$
  insert into public.audit_log (actor_id, actor_type, action, entity_type, entity_id, before_data, after_data, meta)
  values (auth.uid(), case when auth.uid() is null then 'system' else 'user' end,
          p_action, p_entity_type, p_entity_id, p_before, p_after, coalesce(p_meta, '{}'::jsonb));
$$;
revoke all on function public.write_audit(text, text, text, jsonb, jsonb, jsonb) from public, anon, authenticated;

create function public.is_owner() returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select is_owner from public.profiles where id = auth.uid()), false);
$$;

-- Zentrale Rechteprüfung. Reihenfolge: Owner → Status → individuelles Recht → Rolle.
create function public.has_permission(p_key text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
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

-- Alle wirksamen Rechte des angemeldeten Benutzers (für die Oberfläche).
create function public.my_permissions() returns setof text
language sql stable security definer set search_path = ''
as $$
  select p.key from public.permissions p where public.has_permission(p.key);
$$;

-- Abschlussjahr: Sommer, in dem die 9. Klasse endet. Schuljahr wechselt am 1. August.
create function public.default_graduation_year(p_class_level int, p_ref date default current_date)
returns int language sql immutable set search_path = ''
as $$
  select case when p_class_level is null then null
    else (extract(year from p_ref)::int + case when extract(month from p_ref) >= 8 then 1 else 0 end)
         + greatest(9 - p_class_level, 0)
  end;
$$;

create function public.touch_updated_at() returns trigger
language plpgsql set search_path = ''
as $$ begin new.updated_at := now(); return new; end; $$;

create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

-- ===============================================================
-- Registrierung: Profil anlegen (Trigger auf auth.users)
-- ===============================================================

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_token text := new.raw_user_meta_data ->> 'invitation_token';
  v_inv   public.invitations;
  v_role  uuid;
  v_status text := 'pending';
  v_owner boolean := false;
begin
  if not exists (select 1 from public.profiles where is_owner) then
    -- Allererstes Konto: wird Owner (Einrichtung des Systems).
    v_owner := true;
    v_status := 'active';
    select id into v_role from public.roles where key = 'owner';
  elsif v_token is not null then
    select * into v_inv from public.invitations
     where token_hash = encode(sha256(convert_to(v_token, 'UTF8')), 'hex')
       and used_at is null and revoked_at is null and expires_at > now()
     for update;
    if found then
      v_status := 'active';
      v_role := v_inv.role_id;
    end if;
  end if;

  insert into public.profiles (id, email, first_name, last_name, role_id, status, is_owner,
                               hidden_from_member_list, class_level, class_label, graduation_year)
  values (
    new.id, new.email,
    left(coalesce(new.raw_user_meta_data ->> 'first_name', ''), 60),
    left(coalesce(new.raw_user_meta_data ->> 'last_name', ''), 60),
    v_role, v_status, v_owner, v_owner,
    nullif(new.raw_user_meta_data ->> 'class_level', '')::int,
    left(nullif(new.raw_user_meta_data ->> 'class_label', ''), 10),
    public.default_graduation_year(nullif(new.raw_user_meta_data ->> 'class_level', '')::int)
  );

  if v_inv.id is not null then
    update public.invitations set used_at = now(), used_by = new.id where id = v_inv.id;
  end if;

  insert into public.audit_log (actor_id, actor_type, action, entity_type, entity_id, after_data, meta)
  values (new.id, 'user',
          case when v_owner then 'owner.created' when v_inv.id is not null then 'user.registered_with_invitation'
               else 'user.registered_pending' end,
          'profile', new.id::text,
          jsonb_build_object('status', v_status, 'email', new.email),
          jsonb_build_object('invitation_id', v_inv.id));
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- E-Mail-Änderungen ins Profil übernehmen.
create function public.handle_user_email_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.email is distinct from old.email then
    update public.profiles set email = new.email where id = new.id;
  end if;
  return new;
end;
$$;

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row execute function public.handle_user_email_change();

-- ===============================================================
-- Öffentliche Funktionen (ohne Anmeldung)
-- ===============================================================

-- Gibt es schon einen Owner? (Steuert die Einrichtungsseite.)
create function public.owner_exists() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.profiles where is_owner); $$;

-- Ist eine Einladung gültig? Gibt nur den Rollennamen preis.
create function public.check_invitation(p_token text) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select jsonb_build_object('valid', true, 'role', r.name, 'expires_at', i.expires_at)
      from public.invitations i join public.roles r on r.id = i.role_id
     where i.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
       and i.used_at is null and i.revoked_at is null and i.expires_at > now()
  ), jsonb_build_object('valid', false));
$$;

-- ===============================================================
-- Eigene Daten
-- ===============================================================

create function public.update_own_profile(p_phone text, p_phone_visible boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_before jsonb;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  select jsonb_build_object('phone', phone, 'phone_visible', phone_visible) into v_before
    from public.profiles where id = auth.uid();
  update public.profiles
     set phone = nullif(trim(p_phone), ''), phone_visible = coalesce(p_phone_visible, false)
   where id = auth.uid();
  perform public.write_audit('profile.self_update', 'profile', auth.uid()::text, v_before,
    jsonb_build_object('phone', nullif(trim(p_phone), ''), 'phone_visible', coalesce(p_phone_visible, false)));
end;
$$;

-- ===============================================================
-- Verwaltung: Benutzer
-- ===============================================================

-- Gemeinsame Schutzregeln für Eingriffe in fremde Konten.
create function public.assert_can_manage(p_target uuid) returns public.profiles
language plpgsql stable security definer set search_path = ''
as $$
declare v public.profiles; v_admin uuid;
begin
  if not public.has_permission('users.manage') then
    raise exception 'Keine Berechtigung (users.manage)' using errcode = '42501';
  end if;
  select * into v from public.profiles where id = p_target;
  if not found then raise exception 'Benutzer nicht gefunden'; end if;
  if v.is_owner and not public.is_owner() then
    raise exception 'Der Owner kann nur von sich selbst geändert werden' using errcode = '42501';
  end if;
  select id into v_admin from public.roles where key = 'admin';
  if v.role_id = v_admin and not public.is_owner() then
    raise exception 'Administratoren verwaltet nur der Owner' using errcode = '42501';
  end if;
  return v;
end;
$$;
revoke all on function public.assert_can_manage(uuid) from public, anon, authenticated;

create function public.admin_update_member(
  p_user uuid, p_first_name text, p_last_name text, p_class_level int, p_class_label text,
  p_graduation_year int, p_area text
) returns void
language plpgsql security definer set search_path = ''
as $$
declare v public.profiles;
begin
  v := public.assert_can_manage(p_user);
  update public.profiles set
    first_name = left(trim(coalesce(p_first_name, '')), 60),
    last_name = left(trim(coalesce(p_last_name, '')), 60),
    class_level = p_class_level,
    class_label = nullif(trim(p_class_label), ''),
    graduation_year = coalesce(p_graduation_year, public.default_graduation_year(p_class_level)),
    area = nullif(trim(p_area), '')
  where id = p_user;
  perform public.write_audit('user.update', 'profile', p_user::text,
    jsonb_build_object('first_name', v.first_name, 'last_name', v.last_name, 'class_level', v.class_level,
                       'class_label', v.class_label, 'graduation_year', v.graduation_year, 'area', v.area),
    jsonb_build_object('first_name', p_first_name, 'last_name', p_last_name, 'class_level', p_class_level,
                       'class_label', p_class_label, 'graduation_year', p_graduation_year, 'area', p_area));
end;
$$;

create function public.admin_set_role(p_user uuid, p_role uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare v public.profiles; v_key text;
begin
  v := public.assert_can_manage(p_user);
  if v.is_owner then raise exception 'Die Rolle des Owners ist fest'; end if;
  select key into v_key from public.roles where id = p_role;
  if v_key is null then raise exception 'Rolle nicht gefunden'; end if;
  if v_key = 'owner' then raise exception 'Die Owner-Rolle kann nicht vergeben werden'; end if;
  if v_key = 'admin' and not public.is_owner() then
    raise exception 'Nur der Owner ernennt Administratoren' using errcode = '42501';
  end if;
  update public.profiles set role_id = p_role where id = p_user;
  perform public.write_audit('user.role_change', 'profile', p_user::text,
    jsonb_build_object('role_id', v.role_id), jsonb_build_object('role_id', p_role, 'role_key', v_key));
end;
$$;

-- Status: freigeben, sperren, entsperren, archivieren, wieder aufnehmen.
create function public.admin_set_status(p_user uuid, p_status text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v public.profiles; v_role uuid;
begin
  v := public.assert_can_manage(p_user);
  if v.is_owner then raise exception 'Der Status des Owners ist fest'; end if;
  if p_status not in ('active', 'blocked', 'alumni') then raise exception 'Ungültiger Status'; end if;
  if p_user = auth.uid() then raise exception 'Den eigenen Status kann man nicht ändern'; end if;

  if p_status = 'alumni' then
    select id into v_role from public.roles where key = 'ehemalig';
    update public.profiles set status = 'alumni', exit_date = current_date, role_id = v_role where id = p_user;
  elsif p_status = 'active' and v.status = 'alumni' then
    -- Wiedereintritt
    select id into v_role from public.roles where key = 'mitglied';
    update public.profiles set status = 'active', exit_date = null, role_id = v_role,
           entry_date = current_date where id = p_user;
  else
    update public.profiles set status = p_status,
           role_id = coalesce(role_id, (select id from public.roles where key = 'mitglied'))
     where id = p_user;
  end if;
  perform public.write_audit('user.status_change', 'profile', p_user::text,
    jsonb_build_object('status', v.status), jsonb_build_object('status', p_status));
end;
$$;

-- Manuelle Verlängerung der Mitgliedschaft – nur Owner.
create function public.owner_extend_membership(p_user uuid, p_until date) returns void
language plpgsql security definer set search_path = ''
as $$
declare v public.profiles;
begin
  if not public.is_owner() then raise exception 'Nur der Owner kann verlängern' using errcode = '42501'; end if;
  select * into v from public.profiles where id = p_user;
  if not found then raise exception 'Benutzer nicht gefunden'; end if;
  update public.profiles set membership_extended_until = p_until where id = p_user;
  perform public.write_audit('user.membership_extended', 'profile', p_user::text,
    jsonb_build_object('until', v.membership_extended_until), jsonb_build_object('until', p_until));
end;
$$;

-- ===============================================================
-- Verwaltung: Rollen und Rechte
-- ===============================================================

create function public.assert_can_edit_role(p_role uuid) returns text
language plpgsql stable security definer set search_path = ''
as $$
declare v_key text;
begin
  if not public.has_permission('roles.manage') then
    raise exception 'Keine Berechtigung (roles.manage)' using errcode = '42501';
  end if;
  select key into v_key from public.roles where id = p_role;
  if v_key is null then raise exception 'Rolle nicht gefunden'; end if;
  if v_key = 'owner' then raise exception 'Der Owner hat immer alle Rechte'; end if;
  if v_key = 'admin' and not public.is_owner() then
    raise exception 'Administratorrechte legt nur der Owner fest' using errcode = '42501';
  end if;
  return v_key;
end;
$$;
revoke all on function public.assert_can_edit_role(uuid) from public, anon, authenticated;

create function public.set_role_permission(p_role uuid, p_permission text, p_enabled boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_key text;
begin
  v_key := public.assert_can_edit_role(p_role);
  if p_enabled then
    insert into public.role_permissions values (p_role, p_permission) on conflict do nothing;
  else
    delete from public.role_permissions where role_id = p_role and permission_key = p_permission;
  end if;
  perform public.write_audit('role.permission_change', 'role', p_role::text, null,
    jsonb_build_object('role_key', v_key, 'permission', p_permission, 'enabled', p_enabled));
end;
$$;

create function public.create_role(p_key text, p_name text, p_description text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if not public.has_permission('roles.manage') then
    raise exception 'Keine Berechtigung (roles.manage)' using errcode = '42501';
  end if;
  insert into public.roles (key, name, description, is_system)
  values (lower(trim(p_key)), trim(p_name), coalesce(trim(p_description), ''), false)
  returning id into v_id;
  perform public.write_audit('role.create', 'role', v_id::text, null,
    jsonb_build_object('key', p_key, 'name', p_name));
  return v_id;
end;
$$;

create function public.delete_role(p_role uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare v public.roles;
begin
  if not public.has_permission('roles.manage') then
    raise exception 'Keine Berechtigung (roles.manage)' using errcode = '42501';
  end if;
  select * into v from public.roles where id = p_role;
  if not found then raise exception 'Rolle nicht gefunden'; end if;
  if v.is_system then raise exception 'Standardrollen können nicht gelöscht werden'; end if;
  if exists (select 1 from public.profiles where role_id = p_role) then
    raise exception 'Die Rolle ist noch Benutzern zugewiesen';
  end if;
  delete from public.roles where id = p_role;
  perform public.write_audit('role.delete', 'role', p_role::text, to_jsonb(v), null);
end;
$$;

-- Individuelles Recht setzen (p_granted = null entfernt die Ausnahme).
create function public.set_user_override(p_user uuid, p_permission text, p_granted boolean, p_expires_at timestamptz)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v public.profiles; v_admin uuid;
begin
  if not public.has_permission('roles.manage') then
    raise exception 'Keine Berechtigung (roles.manage)' using errcode = '42501';
  end if;
  select * into v from public.profiles where id = p_user;
  if not found then raise exception 'Benutzer nicht gefunden'; end if;
  if v.is_owner then raise exception 'Der Owner hat immer alle Rechte'; end if;
  select id into v_admin from public.roles where key = 'admin';
  if v.role_id = v_admin and not public.is_owner() then
    raise exception 'Administratorrechte legt nur der Owner fest' using errcode = '42501';
  end if;
  if p_granted is null then
    delete from public.user_permission_overrides where user_id = p_user and permission_key = p_permission;
  else
    insert into public.user_permission_overrides (user_id, permission_key, granted, expires_at, created_by)
    values (p_user, p_permission, p_granted, p_expires_at, auth.uid())
    on conflict (user_id, permission_key)
    do update set granted = excluded.granted, expires_at = excluded.expires_at,
                  created_by = excluded.created_by, created_at = now();
  end if;
  perform public.write_audit('user.permission_override', 'profile', p_user::text, null,
    jsonb_build_object('permission', p_permission, 'granted', p_granted, 'expires_at', p_expires_at));
end;
$$;

-- ===============================================================
-- Einladungen
-- ===============================================================

-- Erstellt eine Einladung und gibt den Klartext-Token genau einmal zurück.
create function public.create_invitation(p_role uuid, p_email text, p_note text, p_valid_days int)
returns text
language plpgsql security definer set search_path = ''
as $$
declare v_token text; v_key text; v_id uuid;
begin
  if not public.has_permission('users.invite') then
    raise exception 'Keine Berechtigung (users.invite)' using errcode = '42501';
  end if;
  select key into v_key from public.roles where id = p_role;
  if v_key is null then raise exception 'Rolle nicht gefunden'; end if;
  if v_key = 'owner' then raise exception 'Für die Owner-Rolle gibt es keine Einladung'; end if;
  if v_key = 'admin' and not public.is_owner() then
    raise exception 'Nur der Owner lädt Administratoren ein' using errcode = '42501';
  end if;
  if p_valid_days not between 1 and 30 then raise exception 'Gültigkeit: 1 bis 30 Tage'; end if;

  v_token := encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.invitations (token_hash, role_id, email, note, created_by, expires_at)
  values (encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), p_role, nullif(trim(p_email), ''),
          nullif(trim(p_note), ''), auth.uid(), now() + make_interval(days => p_valid_days))
  returning id into v_id;
  perform public.write_audit('invitation.create', 'invitation', v_id::text, null,
    jsonb_build_object('role_key', v_key, 'email', nullif(trim(p_email), ''), 'valid_days', p_valid_days));
  return v_token;
end;
$$;

create function public.revoke_invitation(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_permission('users.invite') then
    raise exception 'Keine Berechtigung (users.invite)' using errcode = '42501';
  end if;
  update public.invitations set revoked_at = now() where id = p_id and used_at is null and revoked_at is null;
  if not found then raise exception 'Einladung nicht gefunden oder bereits verwendet'; end if;
  perform public.write_audit('invitation.revoke', 'invitation', p_id::text);
end;
$$;

-- ===============================================================
-- Mitgliedschaft: automatischer Austritt am 31. Juli
-- ===============================================================

create function public.run_membership_expiry(p_today date default current_date) returns int
language plpgsql security definer set search_path = ''
as $$
declare v_role uuid; v_count int := 0; r record;
begin
  select id into v_role from public.roles where key = 'ehemalig';
  for r in
    select id, graduation_year from public.profiles
     where status = 'active' and not is_owner and graduation_year is not null
       and p_today > make_date(graduation_year, 7, 31)
       and (membership_extended_until is null or p_today > membership_extended_until)
     for update
  loop
    update public.profiles
       set status = 'alumni', role_id = v_role,
           exit_date = greatest(make_date(r.graduation_year, 7, 31), coalesce(membership_extended_until, make_date(r.graduation_year, 7, 31)))
     where id = r.id;
    insert into public.audit_log (actor_type, action, entity_type, entity_id, after_data)
    values ('system', 'user.membership_expired', 'profile', r.id::text,
            jsonb_build_object('graduation_year', r.graduation_year));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke all on function public.run_membership_expiry(date) from public, anon, authenticated;

-- ===============================================================
-- Row Level Security
-- ===============================================================

alter table public.roles enable row level security;
alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;
alter table public.profiles enable row level security;
alter table public.user_permission_overrides enable row level security;
alter table public.invitations enable row level security;

revoke insert, update, delete, truncate on public.roles, public.permissions, public.role_permissions,
  public.profiles, public.user_permission_overrides, public.invitations from anon, authenticated;
revoke all on public.roles, public.permissions, public.role_permissions, public.profiles,
  public.user_permission_overrides, public.invitations from anon;
grant select on public.roles, public.permissions, public.role_permissions, public.profiles,
  public.user_permission_overrides, public.invitations to authenticated;

create policy "Rollen lesen" on public.roles for select to authenticated using (true);
create policy "Rechte lesen" on public.permissions for select to authenticated using (true);
create policy "Rollenrechte lesen" on public.role_permissions for select to authenticated using (true);

create policy "Eigenes Profil oder Benutzerverwaltung" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.has_permission('users.view'));

create policy "Eigene oder verwaltete Einzelrechte" on public.user_permission_overrides for select to authenticated
  using (user_id = (select auth.uid()) or public.has_permission('roles.manage') or public.has_permission('users.view'));

create policy "Einladungen für Berechtigte" on public.invitations for select to authenticated
  using (public.has_permission('users.invite'));

-- Protokolle lesen (Phase 0 hatte noch keine Leseregeln).
grant select on public.audit_log, public.error_log to authenticated;
create policy "Änderungsprotokoll lesen" on public.audit_log for select to authenticated
  using (public.has_permission('audit.view'));
create policy "Fehlerprotokoll lesen" on public.error_log for select to authenticated
  using (public.has_permission('system.view'));

-- Funktionsrechte: Standard ist kein Zugriff, dann gezielt freigeben.
revoke all on function public.is_owner(), public.has_permission(text), public.my_permissions(),
  public.update_own_profile(text, boolean), public.admin_update_member(uuid, text, text, int, text, int, text),
  public.admin_set_role(uuid, uuid), public.admin_set_status(uuid, text), public.owner_extend_membership(uuid, date),
  public.set_role_permission(uuid, text, boolean), public.create_role(text, text, text), public.delete_role(uuid),
  public.set_user_override(uuid, text, boolean, timestamptz), public.create_invitation(uuid, text, text, int),
  public.revoke_invitation(uuid), public.owner_exists(), public.check_invitation(text),
  public.default_graduation_year(int, date), public.handle_new_user(), public.handle_user_email_change()
  from public, anon, authenticated;

grant execute on function public.owner_exists(), public.check_invitation(text) to anon, authenticated;
grant execute on function public.is_owner(), public.has_permission(text), public.my_permissions(),
  public.update_own_profile(text, boolean), public.admin_update_member(uuid, text, text, int, text, int, text),
  public.admin_set_role(uuid, uuid), public.admin_set_status(uuid, text), public.owner_extend_membership(uuid, date),
  public.set_role_permission(uuid, text, boolean), public.create_role(text, text, text), public.delete_role(uuid),
  public.set_user_override(uuid, text, boolean, timestamptz), public.create_invitation(uuid, text, text, int),
  public.revoke_invitation(uuid), public.default_graduation_year(int, date)
  to authenticated;

-- Schema-Version für die Statusseite
create or replace function public.health_check()
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('ok', true, 'db_time', now(), 'schema_version', '20261214000002');
$$;
