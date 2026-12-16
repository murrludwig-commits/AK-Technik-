-- ===============================================================
-- Vorab-Freischaltung per E-Mail
-- Owner/Admins hinterlegen eine E-Mail mit Name, Rolle und Personenart
-- (Lehrer/Schüler). Die Person gibt später nur ihre E-Mail ein, wählt ein
-- Passwort und bestätigt die E-Mail-Adresse – danach ist sie sofort mit
-- der hinterlegten Rolle aktiv.
-- ===============================================================

alter table public.profiles
  add column person_type text check (person_type in ('schueler', 'lehrer'));

create table public.pre_registrations (
  id          uuid primary key default gen_random_uuid(),
  email       text not null check (email = lower(email) and length(email) <= 254),
  first_name  text not null check (length(first_name) between 1 and 60),
  last_name   text not null check (length(last_name) between 1 and 60),
  role_id     uuid not null references public.roles(id),
  person_type text not null check (person_type in ('schueler', 'lehrer')),
  class_level int check (class_level between 1 and 13),
  class_label text check (length(class_label) <= 10),
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  used_at     timestamptz,
  used_by     uuid references public.profiles(id) on delete set null,
  revoked_at  timestamptz
);

-- Je E-Mail höchstens eine offene Freischaltung.
create unique index pre_registrations_open_email on public.pre_registrations (email)
  where used_at is null and revoked_at is null;

alter table public.pre_registrations enable row level security;
create policy "Vorab-Freischaltungen lesen" on public.pre_registrations
  for select to authenticated using (public.has_permission('users.invite'));

-- ---------------------------------------------------------------
-- Anlegen / Widerrufen (users.invite; Admins nur durch den Owner)
-- ---------------------------------------------------------------
create function public.pre_registration_save(
  p_email text, p_first_name text, p_last_name text, p_role uuid,
  p_person_type text, p_class_level int, p_class_label text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_key text; v_id uuid; v_email text := lower(trim(p_email));
begin
  if not public.has_permission('users.invite') then
    raise exception 'Keine Berechtigung (users.invite)' using errcode = '42501';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Ungültige E-Mail-Adresse'; end if;
  select key into v_key from public.roles where id = p_role;
  if v_key is null then raise exception 'Rolle nicht gefunden'; end if;
  if v_key = 'owner' then raise exception 'Die Owner-Rolle kann nicht vergeben werden'; end if;
  if v_key = 'admin' and not public.is_owner() then
    raise exception 'Nur der Owner schaltet Administratoren frei' using errcode = '42501';
  end if;
  if p_person_type not in ('schueler', 'lehrer') then raise exception 'Bitte Lehrer oder Schüler wählen'; end if;
  if exists (select 1 from auth.users where lower(email) = v_email) then
    raise exception 'Für diese E-Mail gibt es schon ein Konto';
  end if;
  if exists (select 1 from public.pre_registrations
              where email = v_email and used_at is null and revoked_at is null) then
    raise exception 'Diese E-Mail ist bereits freigeschaltet';
  end if;

  insert into public.pre_registrations (email, first_name, last_name, role_id, person_type,
                                        class_level, class_label, created_by)
  values (v_email, trim(p_first_name), trim(p_last_name), p_role, p_person_type,
          case when p_person_type = 'schueler' then p_class_level end,
          case when p_person_type = 'schueler' then nullif(trim(p_class_label), '') end,
          auth.uid())
  returning id into v_id;

  perform public.write_audit('pre_registration.create', 'pre_registration', v_id::text, null,
    jsonb_build_object('email', v_email, 'role_key', v_key, 'person_type', p_person_type));
  return v_id;
end;
$$;

create function public.pre_registration_revoke(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_permission('users.invite') then
    raise exception 'Keine Berechtigung (users.invite)' using errcode = '42501';
  end if;
  update public.pre_registrations set revoked_at = now()
   where id = p_id and used_at is null and revoked_at is null;
  if not found then raise exception 'Freischaltung nicht gefunden oder bereits verwendet'; end if;
  perform public.write_audit('pre_registration.revoke', 'pre_registration', p_id::text);
end;
$$;

-- ---------------------------------------------------------------
-- Öffentlich: Ist diese E-Mail freigeschaltet? Gibt nur ja/nein preis,
-- keinen Namen und keine Rolle.
-- ---------------------------------------------------------------
create function public.pre_registration_check(p_email text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.pre_registrations
                  where email = lower(trim(p_email)) and used_at is null and revoked_at is null)
     and not exists (select 1 from auth.users where lower(email) = lower(trim(p_email)));
$$;

-- ---------------------------------------------------------------
-- Neues Konto: Einladung, Vorab-Freischaltung oder „wartet auf Freigabe“
-- ---------------------------------------------------------------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_token text := new.raw_user_meta_data ->> 'invitation_token';
  v_inv   public.invitations;
  v_pre   public.pre_registrations;
  v_role  uuid;
  v_status text := 'pending';
  v_owner boolean := false;
  v_first text := left(coalesce(new.raw_user_meta_data ->> 'first_name', ''), 60);
  v_last  text := left(coalesce(new.raw_user_meta_data ->> 'last_name', ''), 60);
  v_level int := nullif(new.raw_user_meta_data ->> 'class_level', '')::int;
  v_label text := left(nullif(new.raw_user_meta_data ->> 'class_label', ''), 10);
  v_type  text;
begin
  if not exists (select 1 from public.profiles where is_owner) then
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

  -- Vorab-Freischaltung: Name, Rolle und Klasse kommen vom Owner/Admin,
  -- nicht aus dem Formular der Person.
  if not v_owner and v_inv.id is null then
    select * into v_pre from public.pre_registrations
     where email = lower(new.email) and used_at is null and revoked_at is null
     for update;
    if found then
      v_status := 'active';
      v_role := v_pre.role_id;
      v_first := v_pre.first_name;
      v_last := v_pre.last_name;
      v_level := v_pre.class_level;
      v_label := v_pre.class_label;
      v_type := v_pre.person_type;
    end if;
  end if;

  insert into public.profiles (id, email, first_name, last_name, role_id, status, is_owner,
                               hidden_from_member_list, class_level, class_label, graduation_year,
                               person_type)
  values (new.id, new.email, v_first, v_last, v_role, v_status, v_owner, v_owner,
          v_level, v_label,
          case when v_type = 'lehrer' then null else public.default_graduation_year(v_level) end,
          v_type);

  if v_inv.id is not null then
    update public.invitations set used_at = now(), used_by = new.id where id = v_inv.id;
  end if;
  if v_pre.id is not null then
    update public.pre_registrations set used_at = now(), used_by = new.id where id = v_pre.id;
  end if;

  insert into public.audit_log (actor_id, actor_type, action, entity_type, entity_id, after_data, meta)
  values (new.id, 'user',
          case when v_owner then 'owner.created'
               when v_inv.id is not null then 'user.registered_with_invitation'
               when v_pre.id is not null then 'user.registered_pre_registered'
               else 'user.registered_pending' end,
          'profile', new.id::text,
          jsonb_build_object('status', v_status, 'email', new.email),
          jsonb_build_object('invitation_id', v_inv.id, 'pre_registration_id', v_pre.id));
  return new;
end;
$$;

revoke all on function public.pre_registration_save(text, text, text, uuid, text, int, text) from public, anon;
revoke all on function public.pre_registration_revoke(uuid) from public, anon;
grant execute on function public.pre_registration_save(text, text, text, uuid, text, int, text) to authenticated;
grant execute on function public.pre_registration_revoke(uuid) to authenticated;
grant execute on function public.pre_registration_check(text) to anon, authenticated;
