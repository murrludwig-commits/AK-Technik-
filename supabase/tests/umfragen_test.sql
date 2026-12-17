-- Datenbanktest Umfragen. Wird zurückgerollt (ALLE_TESTS_BESTANDEN).
do $$
declare
  v_o uuid; v_a uuid := gen_random_uuid(); v_m uuid := gen_random_uuid(); v_n uuid := gen_random_uuid(); v_p uuid := gen_random_uuid();
  v_poll uuid; v_anon uuid; v_term uuid; o1 uuid; o2 uuid; a1 uuid; a2 uuid; r jsonb; v_ok boolean; n int;
begin
  select id into v_o from public.profiles where is_owner;
  insert into auth.users (id, email) values (v_a, 'ua@test.invalid'), (v_m, 'um@test.invalid'), (v_n, 'un@test.invalid'), (v_p, 'up@test.invalid');
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.admin_set_status(v_a, 'active');
  perform public.admin_set_role(v_a, (select id from public.roles where key = 'admin'));
  perform public.admin_set_status(v_m, 'active');
  perform public.admin_set_status(v_n, 'active');
  update public.profiles set first_name = 'Mia', last_name = 'Umfrage' where id = v_m;

  -- 1) Wartende Person darf nicht anlegen
  perform set_config('request.jwt.claims', json_build_object('sub', v_p, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  v_ok := false; begin perform public.poll_create('{"title":"Test","options":[{"label":"a"},{"label":"b"}]}'); exception when others then v_ok := true; end;
  assert v_ok, '1: Wartende Person konnte anlegen';

  -- 2) Mitglied M legt Abstimmung an → Benachrichtigung an N
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  v_ok := false; begin perform public.poll_create('{"title":"Nur eine","options":[{"label":"a"}]}'); exception when others then v_ok := true; end;
  assert v_ok, '2: Umfrage mit einer Antwort angelegt';
  v_poll := public.poll_create(jsonb_build_object('title', 'T-Shirt-Farbe', 'kind', 'abstimmung', 'closes_at', now() + interval '3 days',
             'options', jsonb_build_array(jsonb_build_object('label', 'Schwarz'), jsonb_build_object('label', 'Blau'))));
  select id into o1 from public.poll_options where poll_id = v_poll and label = 'Schwarz';
  select id into o2 from public.poll_options where poll_id = v_poll and label = 'Blau';
  assert exists (select 1 from public.notifications where user_id = v_n and kind = 'umfrage' and link = '/umfragen/' || v_poll), '3: keine Benachrichtigung';

  -- 4) Einfachauswahl: zwei Antworten abgelehnt; Stimme änderbar
  v_ok := false; begin perform public.poll_vote(v_poll, array[o1, o2]); exception when others then v_ok := true; end;
  assert v_ok, '4: Mehrfachwahl bei Einfachauswahl';
  perform public.poll_vote(v_poll, array[o1]);
  perform public.poll_vote(v_poll, array[o2]);
  r := public.poll_results(v_poll);
  assert (r->>'teilnehmer')::int = 1 and (r->'optionen'->1->>'stimmen')::int = 1 and (r->'optionen'->0->>'stimmen')::int = 0, '5: Stimme nicht geändert: ' || r::text;
  assert (r->'optionen'->1->'namen')->>0 = 'Mia Umfrage' and (r->'optionen'->1->>'meine')::boolean, '6: Name/eigene Wahl fehlt';

  -- 7) Stimmen sind nicht direkt lesbar
  execute 'set local role authenticated';
  v_ok := false; begin select count(*) into n from public.poll_votes; exception when others then v_ok := true; end;
  assert v_ok, '7: poll_votes direkt lesbar';
  execute 'reset role';

  -- 8) Anonyme Umfrage: Stimme ohne Namen, nur einmal
  v_anon := public.poll_create(jsonb_build_object('title', 'Zufriedenheit', 'anonymous', true,
             'options', jsonb_build_array(jsonb_build_object('label', 'gut'), jsonb_build_object('label', 'schlecht'))));
  select id into a1 from public.poll_options where poll_id = v_anon and label = 'gut';
  perform public.poll_vote(v_anon, array[a1]);
  assert (select user_id from public.poll_votes where poll_id = v_anon) is null, '8: anonyme Stimme mit Namen';
  v_ok := false; begin perform public.poll_vote(v_anon, array[a1]); exception when others then v_ok := true; end;
  assert v_ok, '9: doppelt anonym abgestimmt';
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  r := public.poll_results(v_anon);
  assert jsonb_array_length(r->'optionen'->0->'namen') = 0 and (r->'optionen'->0->>'stimmen')::int = 1, '10: Admin sieht anonyme Namen';

  -- 11) Terminfindung: Mehrfachwahl automatisch, Vorschläge brauchen Zeit
  v_ok := false; begin perform public.poll_create('{"title":"Probe","kind":"termin","options":[{"label":"Mo"},{"label":"Di"}]}'); exception when others then v_ok := true; end;
  assert v_ok, '11: Termin ohne Zeit';
  v_term := public.poll_create(jsonb_build_object('title', 'Probe finden', 'kind', 'termin',
             'options', jsonb_build_array(jsonb_build_object('label', 'Mo 15 Uhr', 'starts_at', now() + interval '5 days'),
                                          jsonb_build_object('label', 'Di 15 Uhr', 'starts_at', now() + interval '6 days'))));
  assert (select multiple from public.polls where id = v_term), '12: Terminfindung nicht mehrfach';

  -- 13) Fremde dürfen nicht beenden, anlegende Person schon; danach keine Stimmen mehr
  perform set_config('request.jwt.claims', json_build_object('sub', v_n, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  v_ok := false; begin perform public.poll_close(v_poll); exception when others then v_ok := true; end;
  assert v_ok, '13: Fremder konnte beenden';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  perform public.poll_close(v_poll);
  perform set_config('request.jwt.claims', json_build_object('sub', v_n, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  v_ok := false; begin perform public.poll_vote(v_poll, array[o1]); exception when others then v_ok := true; end;
  assert v_ok, '14: Abstimmung nach Ende';

  -- 15) Erinnerung 24 h vorher nur an Nicht-Abstimmende, nur einmal
  update public.polls set closes_at = now() + interval '2 hours' where id = v_anon;
  delete from public.notifications where kind = 'umfrage' and title like 'Erinnerung:%';
  perform set_config('request.jwt.claims', '{}', true);   -- wie im Zeitplan: ohne angemeldete Person
  n := public.poll_remind_due();
  assert n >= 1, '15: keine Erinnerung';
  assert exists (select 1 from public.notifications where user_id = v_n and title = 'Erinnerung: Zufriedenheit'), '16: N nicht erinnert';
  assert not exists (select 1 from public.notifications where user_id = v_m and title = 'Erinnerung: Zufriedenheit'), '17: M trotz Stimme erinnert';
  assert public.poll_remind_due() = 0, '18: doppelt erinnert';
  raise exception 'ALLE_TESTS_BESTANDEN';
end;
$$;
