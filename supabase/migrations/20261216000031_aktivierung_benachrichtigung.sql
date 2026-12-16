-- ===============================================================
-- Bestätigung beim Aktivieren: Owner und Admins bekommen eine
-- Benachrichtigung (in der App und als Push), sobald eine vorab
-- freigeschaltete Person ihr Konto aktiviert hat.
-- ===============================================================

insert into public.notification_kinds values
  ('mitglied_aktiviert', 'Freigeschaltete Personen haben ihr Konto aktiviert', 85)
on conflict do nothing;

create or replace function public.activate_pre_registration(p_email text, p_password text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_id uuid := gen_random_uuid();
  p public.profiles;
  v_role text;
begin
  if length(coalesce(p_password, '')) < 10 then raise exception 'Das Passwort braucht mindestens 10 Zeichen.'; end if;
  if length(p_password) > 72 then raise exception 'Das Passwort ist zu lang (max. 72 Zeichen).'; end if;

  -- Freischaltung sperren, damit zwei gleichzeitige Versuche nicht doppelt anlegen.
  perform 1 from public.pre_registrations
    where email = v_email and used_at is null and revoked_at is null
    for update;
  if not found then
    raise exception 'Für diese E-Mail-Adresse gibt es keine Freischaltung, oder sie wurde schon benutzt.';
  end if;
  if exists (select 1 from auth.users where lower(email) = v_email) then
    raise exception 'Für diese E-Mail gibt es schon ein Konto. Bitte melde dich normal an.';
  end if;

  -- Konto wie Supabase Auth anlegen (bcrypt-Passwort, E-Mail bestätigt).
  -- Der Trigger on_auth_user_created übernimmt Name, Rolle und Klasse aus der Freischaltung.
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change,
                          email_change_token_current, phone_change, phone_change_token, reauthentication_token,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (v_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', v_email,
          extensions.crypt(p_password, extensions.gen_salt('bf', 10)), now(),
          '', '', '', '', '', '', '', '',
          '{"provider":"email","providers":["email"]}', '{}', now(), now());
  insert into auth.identities (id, user_id, provider_id, provider, identity_data, created_at, updated_at, last_sign_in_at)
  values (gen_random_uuid(), v_id, v_id::text, 'email',
          jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true),
          now(), now(), null);

  select * into p from public.profiles where id = v_id and status = 'active';
  if not found then
    raise exception 'Aktivierung fehlgeschlagen';   -- rollt alles zurück
  end if;

  -- Owner und Admins (Recht „Benutzer einladen“) erfahren, dass die Person jetzt drin ist.
  select name into v_role from public.roles where id = p.role_id;
  perform public.notify(
    array(select x.id from public.profiles x
           where x.id <> v_id and (x.status = 'active' or x.is_owner)
             and public.user_has_permission(x.id, 'users.invite')),
    'mitglied_aktiviert',
    trim(p.first_name || ' ' || p.last_name) || ' hat das Konto aktiviert',
    coalesce(v_role, '') || ' · ' || case when p.person_type = 'lehrer' then 'Lehrer/in' else 'Schüler/in' end,
    '/benutzer/' || v_id);
end;
$$;
