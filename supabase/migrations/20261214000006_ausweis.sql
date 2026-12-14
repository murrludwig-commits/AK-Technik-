-- AK Technik Center – „Mein Ausweis“ (vorgezogener Teil von Phase 7, Konzept §10)
-- QR-Codes enthalten nur kurzlebige Zufallskennungen; die Gültigkeit prüft ausschließlich der Server.

-- ---------------------------------------------------------------
-- Profilfoto
-- ---------------------------------------------------------------
alter table public.profiles add column avatar_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Eigener Ordner = eigene Benutzer-ID
create policy "Profilfotos lesen" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and ((storage.foldername(name))[1] = (select auth.uid())::text
         or public.has_permission('users.view') or public.has_permission('badges.manage')));
create policy "Eigenes Profilfoto hochladen" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Eigenes Profilfoto ersetzen" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Eigenes Profilfoto löschen" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

create function public.set_own_avatar(p_path text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  if p_path is not null and p_path !~ ('^' || auth.uid()::text || '/[A-Za-z0-9._-]+$') then
    raise exception 'Ungültiger Bildpfad';
  end if;
  update public.profiles set avatar_path = p_path where id = auth.uid();
  perform public.write_audit('profile.avatar', 'profile', auth.uid()::text, null, jsonb_build_object('foto', p_path is not null));
end;
$$;

-- ---------------------------------------------------------------
-- Ausweis-Kennungen und Scanprotokoll
-- ---------------------------------------------------------------
create table public.badge_tokens (
  token_hash text primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index badge_tokens_user_idx on public.badge_tokens (user_id);

create table public.badge_scans (
  id          bigint generated always as identity primary key,
  scanned_at  timestamptz not null default now(),
  scanned_by  uuid references public.profiles(id) on delete set null,
  user_id     uuid references public.profiles(id) on delete cascade,
  valid       boolean not null,
  reason      text not null
);
create index badge_scans_user_idx on public.badge_scans (user_id, scanned_at desc);

alter table public.badge_tokens enable row level security;   -- keine Richtlinien: nur über Funktionen
alter table public.badge_scans enable row level security;
revoke all on public.badge_tokens, public.badge_scans from anon, authenticated;
grant select on public.badge_scans to authenticated;
create policy "Eigene oder geprüfte Scans lesen" on public.badge_scans for select to authenticated
  using (user_id = (select auth.uid()) or public.has_permission('badges.manage'));

-- Gültig bis: Owner dauerhaft; sonst 31. Juli des Abschlussjahres bzw. Verlängerung.
create function public.badge_valid_until(p public.profiles) returns date
language sql immutable set search_path = ''
as $$
  select case when p.is_owner then null
    else greatest(case when p.graduation_year is null then null else make_date(p.graduation_year, 7, 31) end,
                  p.membership_extended_until) end;
$$;

-- Neue kurzlebige Kennung für den eigenen Ausweis (90 Sekunden).
create function public.issue_badge_token() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v public.profiles; v_token text; v_exp timestamptz := now() + interval '90 seconds';
begin
  select * into v from public.profiles where id = auth.uid();
  if not found then raise exception 'Nicht angemeldet'; end if;
  if not v.is_owner and v.status <> 'active' then raise exception 'Kein gültiger Ausweis: Mitgliedschaft nicht aktiv'; end if;
  delete from public.badge_tokens where user_id = v.id and expires_at < now() - interval '1 minute';
  v_token := encode(extensions.gen_random_bytes(16), 'hex');
  insert into public.badge_tokens (token_hash, user_id, expires_at)
  values (encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), v.id, v_exp);
  return jsonb_build_object('token', v_token, 'expires_at', v_exp);
end;
$$;

-- Ausweis prüfen (Owner/Admins mit badges.manage). Protokolliert jeden Scan.
create function public.check_badge(p_token text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_tok public.badge_tokens; v public.profiles; v_role text; v_until date;
  v_valid boolean := false; v_reason text; v_last timestamptz;
begin
  if not public.has_permission('badges.manage') then
    raise exception 'Keine Berechtigung (badges.manage)' using errcode = '42501';
  end if;
  select * into v_tok from public.badge_tokens
   where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex');
  if not found then
    insert into public.badge_scans (scanned_by, user_id, valid, reason) values (auth.uid(), null, false, 'unbekannt');
    return jsonb_build_object('valid', false, 'reason', 'Unbekannter Code – kein Ausweis dieses Systems.');
  end if;

  select * into v from public.profiles where id = v_tok.user_id;
  select name into v_role from public.roles where id = v.role_id;
  v_until := public.badge_valid_until(v);
  select max(scanned_at) into v_last from public.badge_scans where user_id = v.id and valid;

  if v_tok.expires_at < now() then
    v_reason := 'Code abgelaufen – bitte den Ausweis in der App neu anzeigen lassen (möglicherweise ein Screenshot).';
  elsif not v.is_owner and v.status = 'blocked' then
    v_reason := 'Konto gesperrt.';
  elsif not v.is_owner and v.status = 'alumni' then
    v_reason := 'Mitgliedschaft beendet.';
  elsif not v.is_owner and v.status <> 'active' then
    v_reason := 'Konto noch nicht freigegeben.';
  elsif v_until is not null and v_until < current_date then
    v_reason := 'Ausweis abgelaufen.';
  else
    v_valid := true;
    v_reason := 'Gültig';
  end if;

  insert into public.badge_scans (scanned_by, user_id, valid, reason) values (auth.uid(), v.id, v_valid, v_reason);
  return jsonb_build_object(
    'valid', v_valid, 'reason', v_reason,
    'user_id', v.id, 'name', trim(v.first_name || ' ' || v.last_name), 'role', v_role,
    'class', coalesce(v.class_label, v.class_level::text), 'member_number', v.member_number,
    'status', v.status, 'is_owner', v.is_owner, 'valid_until', v_until, 'area', v.area,
    'avatar_path', v.avatar_path, 'last_scan', v_last);
end;
$$;

revoke all on function public.set_own_avatar(text), public.badge_valid_until(public.profiles),
  public.issue_badge_token(), public.check_badge(text) from public, anon, authenticated;
grant execute on function public.set_own_avatar(text), public.badge_valid_until(public.profiles),
  public.issue_badge_token(), public.check_badge(text) to authenticated;

create or replace function public.health_check()
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('ok', true, 'db_time', now(), 'schema_version', '20261214000006');
$$;
