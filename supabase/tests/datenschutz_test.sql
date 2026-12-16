-- Datenbanktest Phase 10 (Datenschutz). Wird zurückgerollt (ALLE_TESTS_BESTANDEN). Braucht ein vorhandenes Owner-Konto.
do $$
declare v_o uuid; v_a uuid := gen_random_uuid(); v_m uuid := gen_random_uuid(); v_req uuid; r jsonb; v_ok boolean;
begin
  select id into v_o from public.profiles where is_owner;
  insert into auth.users (id, email) values (v_a, 'ds-a@test.invalid'), (v_m, 'ds-m@test.invalid');
  update public.profiles set status = 'active', role_id = (select id from public.roles where key = 'admin'), first_name = 'Ada', last_name = 'Admin' where id = v_a;
  update public.profiles set status = 'active', role_id = (select id from public.roles where key = 'mitglied'), first_name = 'Max', last_name = 'Muster', phone = '0123' where id = v_m;

  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  perform public.set_consent('fotos', true);
  r := public.my_privacy();
  assert (r -> 'einwilligungen' -> 0 ->> 'granted')::boolean, '1: Einwilligung fehlt';
  r := public.my_data_export();
  assert r -> 'profil' ->> 'first_name' = 'Max' and jsonb_array_length(r -> 'einwilligungen') = 1, '2: Export unvollständig';
  v_req := public.request_deletion('Ich verlasse die Schule');
  v_ok := false; begin perform public.request_deletion('nochmal'); exception when others then v_ok := true; end;
  assert v_ok, '3: Doppelter Antrag möglich';
  v_ok := false; begin perform public.privacy_admin_overview(); exception when others then v_ok := true; end;
  assert v_ok, '4: Mitglied sieht Übersicht';
  assert exists (select 1 from public.notifications where user_id = v_a and link = '/system/datenschutz'), '5: Admin nicht benachrichtigt';

  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  r := public.privacy_admin_overview();
  assert jsonb_array_length(r -> 'antraege') >= 1, '6: Antrag fehlt in Übersicht';
  v_ok := false; begin perform public.decide_deletion(v_req, false, ''); exception when others then v_ok := true; end;
  assert v_ok, '7: Ablehnung ohne Grund';
  v_ok := false; begin perform public.retention_rule_save('badge_scans', 30, true); exception when others then v_ok := true; end;
  assert v_ok, '8: Admin ändert Fristen';
  perform public.decide_deletion(v_req, true, null);
  assert (select first_name = 'Gelöschtes' and email is null and phone is null and status = 'blocked' from public.profiles where id = v_m), '9: Nicht anonymisiert';
  assert (select email like '%@geloescht.invalid' and banned_until = 'infinity' from auth.users where id = v_m), '10: Zugang nicht gesperrt';
  assert not exists (select 1 from public.privacy_consents where user_id = v_m), '11: Einwilligungen nicht gelöscht';

  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated')::text, true);
  perform public.retention_rule_save('badge_scans', 30, true);
  r := public.run_retention();
  assert r ? 'audit_log' and r ? 'alumni', '12: Bereinigung unvollständig';
  v_ok := false; begin delete from public.audit_log where id = (select min(id) from public.audit_log); exception when others then v_ok := true; end;
  assert v_ok, '13: Protokoll außerhalb der Frist löschbar';
  raise exception 'ALLE_TESTS_BESTANDEN';
end $$;
