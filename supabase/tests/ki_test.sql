-- Datenbanktest KI-Assistent „AK Info“. Wird vollständig zurückgerollt (ALLE_TESTS_BESTANDEN).
-- Funktioniert mit leerer Datenbank oder mit vorhandenem Owner.
do $$
declare
  v_o uuid; v_a uuid := gen_random_uuid(); v_m uuid := gen_random_uuid(); v_m2 uuid := gen_random_uuid(); v_b uuid := gen_random_uuid();
  v_r jsonb; v_ok boolean; v_msg text; v_i int; v_conv uuid; v_act uuid;
begin
  select id into v_o from public.profiles where is_owner;
  if v_o is null then
    v_o := gen_random_uuid();
    insert into auth.users (id, email) values (v_o, 'o@test.invalid');
  end if;
  insert into auth.users (id, email) values (v_a, 'ka@test.invalid'), (v_m, 'km@test.invalid'), (v_m2, 'km2@test.invalid'), (v_b, 'kb@test.invalid');
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated')::text, true);
  perform public.admin_set_status(v_a, 'active');
  perform public.admin_set_role(v_a, (select id from public.roles where key = 'admin'));
  perform public.admin_set_status(v_m, 'active');
  perform public.admin_set_status(v_m2, 'active');
  perform public.admin_set_status(v_b, 'active');
  perform public.admin_set_role(v_b, (select id from public.roles where key = 'besucher'));
  update public.ai_lock set holder = null, expires_at = null;
  update public.ai_settings set quota_blocked_until = null, daily_limit = 10, enabled = true;

  -- 1) Limits: Mitglied 10, Admin und Owner unbegrenzt
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_r := public.ai_status();
  assert (v_r->>'limit')::int = 10 and (v_r->>'remaining')::int = 10, '1: Mitgliedslimit falsch: ' || v_r::text;
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  assert public.ai_status()->'limit' = 'null'::jsonb, '1: Admin nicht unbegrenzt';
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated')::text, true);
  assert public.ai_status()->'limit' = 'null'::jsonb, '1: Owner nicht unbegrenzt';

  -- 2) Besucher ohne ai.use darf nicht
  perform set_config('request.jwt.claims', json_build_object('sub', v_b, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.ai_begin_request(); exception when others then v_ok := true; end;
  assert v_ok, '2: Besucher durfte KI nutzen';

  -- 3) Ein-Personen-Sperre
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_r := public.ai_begin_request();
  assert (v_r->>'remaining')::int = 9, '3: Restanzahl falsch';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m2, 'role', 'authenticated')::text, true);
  assert (public.ai_status()->>'busy')::boolean, '3: Belegt-Status fehlt';
  v_msg := null; begin perform public.ai_begin_request(); exception when others then v_msg := sqlerrm; end;
  assert v_msg like 'AK Info wird gerade von jemand anderem benutzt%', '3: Zweite Person nicht gesperrt: ' || coalesce(v_msg, 'keine Meldung');
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  perform public.ai_begin_request();   -- gleiche Person darf weitermachen
  perform public.ai_release_lock();
  perform set_config('request.jwt.claims', json_build_object('sub', v_m2, 'role', 'authenticated')::text, true);
  perform public.ai_begin_request();   -- nach Freigabe frei
  perform public.ai_release_lock();
  -- abgelaufene Sperre zählt nicht
  update public.ai_lock set holder = v_m, expires_at = now() - interval '1 second';
  perform public.ai_begin_request();
  perform public.ai_release_lock();

  -- 4) Tageslimit erreicht
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  for v_i in 1..8 loop perform public.ai_begin_request(); end loop;   -- 2 + 8 = 10
  v_msg := null; begin perform public.ai_begin_request(); exception when others then v_msg := sqlerrm; end;
  assert v_msg like 'Dein Tageslimit von 10%', '4: Limit nicht erreicht: ' || coalesce(v_msg, 'keine Meldung');
  assert (public.ai_status()->>'remaining')::int = 0, '4: Rest nicht 0';
  perform public.ai_release_lock();
  -- Admin unbegrenzt
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  for v_i in 1..15 loop perform public.ai_begin_request(); end loop;
  perform public.ai_release_lock();

  -- 5) Individuelles Limit durch Owner, Mitglied darf nicht verwalten
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.ai_set_user_limit(v_m, 'unbegrenzt', null); exception when others then v_ok := true; end;
  assert v_ok, '5: Mitglied konnte Limit ändern';
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated')::text, true);
  perform public.ai_set_user_limit(v_m, 'zahl', 12);
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  assert (public.ai_status()->>'remaining')::int = 2, '5: Individuelles Limit wirkt nicht';
  perform public.ai_begin_request();
  perform public.ai_release_lock();

  -- 6) Kontingent erschöpft: alle gesperrt, Owner kann aufheben
  v_r := public.ai_begin_request();
  perform public.ai_finish_request((v_r->>'usage_id')::bigint, false, 0, 0, '429 RESOURCE_EXHAUSTED', true);
  perform public.ai_release_lock();
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  assert (public.ai_status()->>'quota_blocked')::boolean, '6: Kontingentsperre fehlt';
  v_msg := null; begin perform public.ai_begin_request(); exception when others then v_msg := sqlerrm; end;
  assert v_msg like 'Das KI-Kontingent bei Google ist aufgebraucht%', '6: Admin nicht gesperrt';
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated')::text, true);
  perform public.ai_save_settings(true, 'AK Info', 'gemini-2.5-flash', 10, '', 3, true);
  assert not (public.ai_status()->>'quota_blocked')::boolean, '6: Sperre nicht aufgehoben';

  -- 7) KI ausgeschaltet
  perform public.ai_save_settings(false, 'AK Info', 'gemini-2.5-flash', 10, '', 3, false);
  v_msg := null; begin perform public.ai_begin_request(); exception when others then v_msg := sqlerrm; end;
  assert v_msg = 'AK Info ist derzeit ausgeschaltet.', '7: Ausschalten wirkt nicht';
  perform public.ai_save_settings(true, 'AK Info', 'gemini-2.5-flash', 10, '', 3, false);

  -- 8) Gespräche privat, Aktionen nur einmal entscheidbar und protokolliert
  perform set_config('request.jwt.claims', json_build_object('sub', v_m2, 'role', 'authenticated')::text, true);
  v_conv := public.ai_save_message(null, 'user', '[{"text":"Hallo"}]', 'Hallo');
  v_act := public.ai_propose_action(v_conv, 'create_event', '{"title":"Test"}', 'Termin „Test“ anlegen');
  perform public.ai_decide_action(v_act, 'ausgefuehrt', '{"id":"x"}');
  v_ok := false; begin perform public.ai_decide_action(v_act, 'abgelehnt', null); exception when others then v_ok := true; end;
  assert v_ok, '8: Aktion doppelt entschieden';
  assert exists (select 1 from public.audit_log where entity_id = v_act::text and actor_type = 'ai'), '8: KI-Aktion nicht protokolliert';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.ai_save_message(v_conv, 'user', '[{"text":"x"}]', 'x'); exception when others then v_ok := true; end;
  assert v_ok, '8: Fremdes Gespräch beschreibbar';
  execute 'set local role authenticated';
  assert (select count(*) from public.ai_conversations where id = v_conv) = 0, '8: Fremdes Gespräch lesbar';
  execute 'reset role';

  raise exception 'ALLE_TESTS_BESTANDEN';
end;
$$;
