-- Phase 1b: Weitere Anmeldewege und Kontosicherheit.
-- Zwei-Faktor-Anmeldung (TOTP über Supabase Auth) wird serverseitig erzwungen:
-- Wer einen bestätigten zweiten Faktor hat, bekommt Rechte nur mit einer Sitzung der Stufe aal2.
-- PIN-Sperre für den Schnellzugriff (Bildschirmsperre der App nach Inaktivität).

-- Zweiter Faktor erfüllt? (kein Faktor eingerichtet → nicht nötig)
create function public.mfa_satisfied() returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified');
$$;
revoke all on function public.mfa_satisfied() from public, anon;
grant execute on function public.mfa_satisfied() to authenticated;

create or replace function public.has_permission(p_key text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.mfa_satisfied() and not public.system_blocked(auth.uid(), p_key) and coalesce((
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

-- is_owner() gilt ebenfalls nur mit erfülltem zweiten Faktor
create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.mfa_satisfied() and coalesce((select is_owner from public.profiles where id = auth.uid()), false);
$$;

-- ---------------------------------------------------------------
-- PIN-Sperre
create table public.user_pins (
  user_id      uuid primary key references public.profiles(id) on delete cascade,
  pin_hash     text not null,
  lock_minutes int not null default 5 check (lock_minutes between 1 and 120),
  failed       int not null default 0,
  updated_at   timestamptz not null default now()
);
alter table public.user_pins enable row level security;
revoke all on public.user_pins from anon, authenticated;

create function public.pin_status() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('enabled', p.user_id is not null, 'minutes', coalesce(p.lock_minutes, 5))
    from (select auth.uid() as uid) x left join public.user_pins p on p.user_id = x.uid
   where auth.uid() is not null;
$$;
revoke all on function public.pin_status() from public, anon;
grant execute on function public.pin_status() to authenticated;

create function public.set_pin(p_pin text, p_minutes int) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  if coalesce(p_pin, '') !~ '^\d{4,8}$' then raise exception 'Die PIN braucht 4 bis 8 Ziffern'; end if;
  if p_pin ~ '^(\d)\1+$' or p_pin in ('1234', '12345', '123456', '1234567', '12345678', '4321', '654321') then
    raise exception 'Diese PIN ist zu leicht zu erraten';
  end if;
  insert into public.user_pins (user_id, pin_hash, lock_minutes)
  values (auth.uid(), extensions.crypt(p_pin, extensions.gen_salt('bf', 8)), greatest(1, least(120, coalesce(p_minutes, 5))))
  on conflict (user_id) do update set pin_hash = excluded.pin_hash, lock_minutes = excluded.lock_minutes, failed = 0, updated_at = now();
  perform public.write_audit('security.pin_set', 'profile', auth.uid()::text, null, jsonb_build_object('minuten', p_minutes), '{}'::jsonb);
end;
$$;
revoke all on function public.set_pin(text, int) from public, anon;
grant execute on function public.set_pin(text, int) to authenticated;

create function public.remove_pin() returns void
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.user_pins where user_id = auth.uid();
  perform public.write_audit('security.pin_removed', 'profile', auth.uid()::text, null, '{}'::jsonb, '{}'::jsonb);
end;
$$;
revoke all on function public.remove_pin() from public, anon;
grant execute on function public.remove_pin() to authenticated;

-- PIN prüfen: nach 5 Fehlversuchen werden alle Sitzungen beendet (neu anmelden nötig)
create function public.verify_pin(p_pin text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare p public.user_pins;
begin
  select * into p from public.user_pins where user_id = auth.uid() for update;
  if not found then return jsonb_build_object('ok', true); end if;
  if p.pin_hash = extensions.crypt(coalesce(p_pin, ''), p.pin_hash) then
    update public.user_pins set failed = 0 where user_id = p.user_id;
    return jsonb_build_object('ok', true);
  end if;
  if p.failed + 1 >= 5 then
    update public.user_pins set failed = 0 where user_id = p.user_id;
    delete from auth.sessions where user_id = p.user_id;
    perform public.write_audit('security.pin_lockout', 'profile', p.user_id::text, null, '{}'::jsonb, '{}'::jsonb);
    return jsonb_build_object('ok', false, 'signed_out', true, 'remaining', 0);
  end if;
  update public.user_pins set failed = failed + 1 where user_id = p.user_id;
  return jsonb_build_object('ok', false, 'signed_out', false, 'remaining', 5 - (p.failed + 1));
end;
$$;
revoke all on function public.verify_pin(text) from public, anon;
grant execute on function public.verify_pin(text) to authenticated;

create or replace function public.health_check() returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('ok', true, 'db_time', now(), 'schema_version', '20261216000027');
$$;

-- Zwei-Faktor-Anmeldung zurücksetzen (Handy verloren). Admin-Konten und Owner nur durch den Owner.
create function public.admin_reset_mfa(p_user uuid) returns int
language plpgsql security definer set search_path = ''
as $$
declare v_n int; v_role text; v_owner boolean;
begin
  if not public.has_permission('users.manage') then raise exception 'Keine Berechtigung (users.manage)' using errcode = '42501'; end if;
  select r.key, p.is_owner into v_role, v_owner from public.profiles p left join public.roles r on r.id = p.role_id where p.id = p_user;
  if (v_owner or v_role = 'admin') and not public.is_owner() then raise exception 'Bei Admins setzt das nur der Owner zurück' using errcode = '42501'; end if;
  if v_owner and p_user <> auth.uid() then raise exception 'Das Owner-Konto kann niemand sonst zurücksetzen' using errcode = '42501'; end if;
  delete from auth.mfa_factors where user_id = p_user;
  get diagnostics v_n = row_count;
  delete from auth.sessions where user_id = p_user;
  perform public.write_audit('security.mfa_reset', 'profile', p_user::text, null, jsonb_build_object('faktoren', v_n), '{}'::jsonb);
  perform public.notify(array[p_user], 'system', 'Zwei-Faktor-Anmeldung zurückgesetzt',
    'Richte sie im Profil unter „Sicherheit“ neu ein.', '/profil/sicherheit');
  return v_n;
end;
$$;
revoke all on function public.admin_reset_mfa(uuid) from public, anon;
grant execute on function public.admin_reset_mfa(uuid) to authenticated;

create function public.user_mfa_enabled(p_user uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.has_permission('users.view') and exists (select 1 from auth.mfa_factors where user_id = p_user and status = 'verified');
$$;
revoke all on function public.user_mfa_enabled(uuid) from public, anon;
grant execute on function public.user_mfa_enabled(uuid) to authenticated;
