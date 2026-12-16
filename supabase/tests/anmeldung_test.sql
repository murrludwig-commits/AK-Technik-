-- Datenbanktest Phase 1b (Zwei-Faktor, PIN). Wird zurückgerollt.
do $$
declare v_m uuid := gen_random_uuid(); r jsonb; v_ok boolean;
begin
  insert into auth.users (id, email) values (v_m, 'mfa-m@test.invalid');
  update public.profiles set status = 'active', role_id = (select id from public.roles where key = 'mitglied') where id = v_m;
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  assert public.has_permission('chat.use'), '1: Ohne 2FA keine Rechte';
  insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
  values (gen_random_uuid(), v_m, 'Test', 'totp', 'verified', now(), now(), 'X');
  assert not public.has_permission('chat.use'), '2: 2FA nicht erzwungen (aal1)';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  assert public.has_permission('chat.use'), '3: Mit aal2 keine Rechte';
  v_ok := false; begin perform public.set_pin('1111', 5); exception when others then v_ok := true; end;
  assert v_ok, '4: Einfache PIN akzeptiert';
  perform public.set_pin('4826', 10);
  r := public.pin_status();
  assert (r ->> 'enabled')::boolean and (r ->> 'minutes')::int = 10, '5: PIN-Status falsch';
  r := public.verify_pin('4826');
  assert (r ->> 'ok')::boolean, '6: Richtige PIN abgelehnt';
  insert into auth.sessions (id, user_id, created_at, updated_at) values (gen_random_uuid(), v_m, now(), now());
  for i in 1..4 loop r := public.verify_pin('0000'); end loop;
  assert not (r ->> 'ok')::boolean and (r ->> 'remaining')::int = 1, '7: Fehlversuche falsch gezählt';
  r := public.verify_pin('0000');
  assert (r ->> 'signed_out')::boolean and not exists (select 1 from auth.sessions where user_id = v_m), '8: Nach 5 Fehlversuchen nicht abgemeldet';
  perform public.remove_pin();
  assert not (public.pin_status() ->> 'enabled')::boolean, '9: PIN nicht entfernt';
  raise exception 'ALLE_TESTS_BESTANDEN';
end $$;
