-- Datenbanktest Kalender-Abo und öffentliche Termine. Wird zurückgerollt (ALLE_TESTS_BESTANDEN).
do $$
declare
  v_o uuid; v_a uuid := gen_random_uuid(); v_m uuid := gen_random_uuid(); v_x uuid := gen_random_uuid();
  v_tok text; v_tok2 text; v_ev uuid; v_ev2 uuid; v_ord uuid; v_ok boolean; n int;
begin
  select id into v_o from public.profiles where is_owner;
  if v_o is null then v_o := gen_random_uuid(); insert into auth.users (id, email) values (v_o, 'o@test.invalid'); end if;
  insert into auth.users (id, email) values (v_a, 'ka@test.invalid'), (v_m, 'km@test.invalid'), (v_x, 'kx@test.invalid');
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated')::text, true);
  perform public.admin_set_status(v_a, 'active');
  perform public.admin_set_role(v_a, (select id from public.roles where key = 'admin'));
  perform public.admin_set_status(v_m, 'active');
  insert into public.events (calendar_key, title, starts_at, ends_at, description) values ('ak', 'KT-Probe', now() + interval '1 day', now() + interval '1 day 2 hours', 'geheim') returning id into v_ev;
  insert into public.events (calendar_key, title, starts_at, ends_at, cancelled) values ('ak', 'KT-Abgesagt', now() + interval '2 days', now() + interval '2 days 1 hour', true) returning id into v_ev2;
  v_ord := public.save_order(null, jsonb_build_object('title', 'KT-Owner-Auftrag', 'starts_at', now() + interval '3 days', 'ends_at', now() + interval '3 days 2 hours'));

  -- 1) Mitglied darf nicht freigeben
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  v_ok := false; begin perform public.event_set_public(v_ev, true); exception when others then v_ok := true; end;
  assert v_ok, '1: Mitglied konnte freigeben';
  -- 2) Admin gibt frei (protokolliert)
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  perform public.event_set_public(v_ev, true);
  perform public.event_set_public(v_ev2, true);
  assert exists (select 1 from public.audit_log where action = 'calendar.event.public' and entity_id = v_ev::text), '2: kein Protokoll';
  -- 3) Öffentlich als anon: nur freigegebener, nicht abgesagter Termin
  execute 'set local role anon';
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  select count(*) into n from public.public_events(now(), now() + interval '10 days') where title like 'KT-%';
  assert n = 1, '3: öffentlich ' || n;
  select count(*) into n from public.public_events(now(), now() + interval '800 days');
  assert n = 0, '4: Zeitraum über 400 Tage liefert Daten';
  -- 5) anon kann nicht freigeben, falsches Token liefert nichts
  v_ok := false; begin perform public.event_set_public(v_ev, false); exception when others then v_ok := true; end;
  assert v_ok, '5: anon konnte freigeben';
  select count(*) into n from public.calendar_feed_events('00' || repeat('ab', 23));
  assert n = 0, '6: falsches Token liefert Termine';
  execute 'reset role';

  -- 7) Abo-Link für Mitglied: sieht Termine, aber nicht den Owner-Auftrag
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  v_tok := public.calendar_feed_renew();
  assert length(v_tok) = 48, '7: Token-Format';
  assert (select token_hash <> v_tok from public.calendar_feeds where user_id = v_m), '8: Token im Klartext gespeichert';
  execute 'set local role anon';
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  select count(*) into n from public.calendar_feed_events(v_tok) where title like 'KT-%';
  assert n = 2, '9: Abo liefert ' || n || ' Termine';
  assert not exists (select 1 from public.calendar_feed_events(v_tok) where title like '%Owner-Auftrag%'), '10: Owner-Auftrag sichtbar';
  execute 'reset role';
  -- 11) Neuer Link macht alten ungültig; Widerruf
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  v_tok2 := public.calendar_feed_renew();
  assert (select count(*) from public.calendar_feed_events(v_tok)) = 0, '11: alter Link gilt noch';
  assert (select count(*) from public.calendar_feed_events(v_tok2)) > 0, '12: neuer Link geht nicht';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  perform public.calendar_feed_revoke();
  assert (select count(*) from public.calendar_feed_events(v_tok2)) = 0, '13: widerrufener Link gilt noch';
  -- 14) Nicht freigeschaltete Person bekommt kein Abo
  perform set_config('request.jwt.claims', json_build_object('sub', v_x, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  v_ok := false; begin perform public.calendar_feed_renew(); exception when others then v_ok := true; end;
  assert v_ok, '14: Wartende Person bekommt Abo';
  raise exception 'ALLE_TESTS_BESTANDEN';
end;
$$;

-- Freigabe bei Aufträgen bleibt beim erneuten Speichern erhalten (5 Prüfungen).
do $$
declare v_o uuid; v_ord uuid; v_ev uuid; v_ok boolean;
begin
  select id into v_o from public.profiles where is_owner;
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  v_ord := public.save_order(null, jsonb_build_object('title', 'KP-Fest', 'starts_at', now() + interval '5 days', 'ends_at', now() + interval '5 days 2 hours', 'setup_from', now() + interval '5 days' - interval '1 hour'));
  select id into v_ev from public.events where order_id = v_ord and kind = 'auftrag';
  perform public.event_set_public(v_ev, true);
  perform public.save_order(v_ord, jsonb_build_object('title', 'KP-Fest neu', 'starts_at', now() + interval '6 days', 'ends_at', now() + interval '6 days 2 hours', 'setup_from', now() + interval '6 days' - interval '1 hour'));
  assert (select is_public from public.events where order_id = v_ord and kind = 'auftrag'), '1: Freigabe verloren';
  assert not (select is_public from public.events where order_id = v_ord and kind = 'aufbau'), '2: Aufbau öffentlich';
  v_ok := false; begin perform public.event_set_public((select id from public.events where order_id = v_ord and kind = 'aufbau'), true); exception when others then v_ok := true; end;
  assert v_ok, '3: Aufbau freigebbar';
  assert exists (select 1 from public.public_events(now(), now() + interval '10 days') where title = 'KP-Fest neu'), '4: nicht öffentlich sichtbar';
  perform public.set_order_status(v_ord, 'abgebrochen');
  assert not exists (select 1 from public.public_events(now(), now() + interval '10 days') where title = 'KP-Fest neu'), '5: abgesagter Auftrag öffentlich';
  raise exception 'ALLE_TESTS_BESTANDEN';
end $$;
