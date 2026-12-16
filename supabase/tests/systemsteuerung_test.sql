-- Datenbanktest Phase 10 (Systemsteuerung). Wird zurückgerollt (ALLE_TESTS_BESTANDEN). Braucht ein vorhandenes Owner-Konto.
do $$
declare v_o uuid; v_a uuid := gen_random_uuid(); v_m uuid := gen_random_uuid(); r jsonb; v_ok boolean; v_n int;
begin
  select id into v_o from public.profiles where is_owner;
  insert into auth.users (id, email) values (v_a, 'sys-a@test.invalid'), (v_m, 'sys-m@test.invalid');
  update public.profiles set status = 'active', role_id = (select id from public.roles where key = 'admin'), first_name = 'Ada', last_name = 'Admin' where id = v_a;
  update public.profiles set status = 'active', role_id = (select id from public.roles where key = 'mitglied'), first_name = 'Max', last_name = 'Muster' where id = v_m;
  insert into auth.sessions (id, user_id, created_at, updated_at, user_agent, ip) values (gen_random_uuid(), v_m, now(), now(), 'Testbrowser', '10.0.0.1');
  assert exists (select 1 from public.login_log where user_id = v_m and ip = '10.0.0.1'), '1: Anmeldung nicht protokolliert';

  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  assert public.has_permission('chat.use') and public.has_permission('inventory.view'), '2: Grundrechte fehlen';
  v_ok := false; begin perform public.set_feature('chat', false); exception when others then v_ok := true; end;
  assert v_ok, '3: Mitglied schaltet Funktionen';

  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated')::text, true);
  perform public.set_feature('chat', false);
  assert public.has_permission('chat.use'), '4: Owner von Abschaltung betroffen';
  assert not public.user_has_permission(v_m, 'chat.use') and not public.user_has_permission(v_a, 'chat.use'), '5: Abschaltung wirkt nicht';
  assert public.user_has_permission(v_m, 'inventory.view'), '6: Abschaltung trifft falsche Funktion';
  perform public.set_feature('chat', true);

  v_n := public.set_system_mode('emergency', true, 'Test');
  assert v_n >= 1 and not exists (select 1 from auth.sessions where user_id = v_m), '7: Notfall meldet nicht ab';
  assert not public.user_has_permission(v_m, 'inventory.view'), '8: Mitglied im Notfall nicht gesperrt';
  assert public.user_has_permission(v_a, 'inventory.view'), '9: Admin im Notfall gesperrt';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  r := public.system_state_public();
  assert (r ->> 'blocked')::boolean and r ->> 'emergency_message' = 'Test', '10: Zustand falsch für Mitglied';
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  r := public.system_state_public();
  assert not (r ->> 'blocked')::boolean, '11: Admin gilt als gesperrt';
  v_ok := false; begin perform public.set_system_mode('emergency', false, ''); exception when others then v_ok := true; end;
  assert v_ok, '12: Admin schaltet Notfall';
  r := public.system_status();
  assert r ? 'db_bytes' and r ? 'zeitplaene' and jsonb_array_length(r -> 'zeitplaene') >= 3, '13: Systemstatus unvollständig';
  r := public.security_overview();
  assert r ? 'sitzungen' and jsonb_array_length(r -> 'anmeldungen') >= 1, '14: Sicherheit unvollständig';
  v_ok := false; begin perform public.sign_out_user(v_o); exception when others then v_ok := true; end;
  assert v_ok, '15: Admin meldet Owner ab';

  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated')::text, true);
  perform public.set_system_mode('emergency', false, '');
  assert public.user_has_permission(v_m, 'inventory.view'), '16: Nach Notfall weiter gesperrt';
  raise exception 'ALLE_TESTS_BESTANDEN';
end $$;
