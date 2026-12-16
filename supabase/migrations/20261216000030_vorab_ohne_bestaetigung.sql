-- ===============================================================
-- Vorab freigeschaltete E-Mails: Konto ohne Bestätigungs-Mail anlegen.
-- Die E-Mail-Bestätigung bleibt im Projekt eingeschaltet (Einladungslinks
-- usw.). Nur wer vom Owner/Admin vorab hinterlegt wurde, bekommt sein Konto
-- direkt als bestätigt – die Rolle stammt aus der Freischaltung.
-- ===============================================================

create function public.activate_pre_registration(p_email text, p_password text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_id uuid := gen_random_uuid();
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

  if not exists (select 1 from public.profiles where id = v_id and status = 'active') then
    raise exception 'Aktivierung fehlgeschlagen';   -- rollt alles zurück
  end if;
end;
$$;
revoke all on function public.activate_pre_registration(text, text) from public;
grant execute on function public.activate_pre_registration(text, text) to anon, authenticated;
