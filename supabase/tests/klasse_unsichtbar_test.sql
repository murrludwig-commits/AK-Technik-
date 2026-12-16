-- Datenbanktest: Pflichtangabe Klasse und unsichtbarer Owner. Wird zurückgerollt.
do $$
declare
  v_owner uuid := public.owner_id();
  v_a uuid := gen_random_uuid(); v_m1 uuid := gen_random_uuid(); v_m2 uuid := gen_random_uuid();
  v_central uuid := (select id from public.conversations where kind = 'zentral');
  v_msg uuid; v_msg_m1 uuid; v_dm uuid; v_dm_msg uuid; v_order uuid; v_task uuid; v_ok boolean; n int;
  p public.profiles;
begin
  -- Testpersonen (als Datenbank-Admin angelegt)
  insert into auth.users (id, email) values (v_a, 'u-a@test.invalid'), (v_m1, 'u-m1@test.invalid'), (v_m2, 'u-m2@test.invalid');
  update public.profiles set status = 'active', role_id = (select id from public.roles where key = 'admin'), first_name = 'Ada', last_name = 'Admin' where id = v_a;
  update public.profiles set status = 'active', role_id = (select id from public.roles where key = 'mitarbeiter'), first_name = 'Max', last_name = 'Eins' where id = v_m1;
  update public.profiles set status = 'active', role_id = (select id from public.roles where key = 'mitarbeiter'), first_name = 'Mia', last_name = 'Zwei' where id = v_m2;

  -- 1. Klasse selbst eintragen (nur einmal)
  perform set_config('request.jwt.claims', json_build_object('sub', v_m1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  v_ok := false; begin perform public.set_my_class('schueler', null, ''); exception when others then v_ok := true; end;
  assert v_ok, '1: Schüler ohne Stufe akzeptiert';
  perform public.set_my_class('schueler', 7, '7b');
  select * into p from public.profiles where id = v_m1;
  assert p.class_level = 7 and p.class_label = '7b' and p.person_type = 'schueler' and p.graduation_year is not null, '2: Klasse nicht gespeichert';
  v_ok := false; begin perform public.set_my_class('schueler', 5, '5a'); exception when others then v_ok := true; end;
  assert v_ok, '3: Klasse ließ sich nachträglich ändern';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m2, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.set_my_class('lehrer', 8, '8a');
  select * into p from public.profiles where id = v_m2;
  assert p.person_type = 'lehrer' and p.class_level is null and p.graduation_year is null, '4: Lehrer falsch gespeichert';

  -- Inhalte des Owners anlegen
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  v_msg := public.chat_send(v_central, 'Geheim an @Mia Zwei', null, null);
  v_dm := public.chat_open_direct(v_m1);
  v_dm_msg := public.chat_send(v_dm, 'Direkt an Max', null, null);
  insert into public.orders (title, starts_at, ends_at, created_by)
  values ('Owner-Auftrag', now() + interval '2 days', now() + interval '2 days 2 hours', v_owner) returning id into v_order;
  insert into public.tasks (title, created_by) values ('Owner-Aufgabe', v_owner) returning id into v_task;
  insert into public.task_comments (task_id, user_id, body) values (v_task, v_owner, 'Owner-Kommentar');
  perform set_config('request.jwt.claims', json_build_object('sub', v_m1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  v_msg_m1 := public.chat_send(v_central, 'Normale Nachricht', null, null);

  -- 2. Sicht eines normalen Mitglieds (mit RLS)
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  select count(*) into n from public.messages where id = v_msg;      assert n = 0, '5: Mitglied sieht Owner-Nachricht';
  select count(*) into n from public.messages where id = v_msg_m1;   assert n = 1, '6: Eigene Nachricht unsichtbar';
  select count(*) into n from public.messages where id = v_dm_msg;   assert n = 1, '7: Direktnachricht des Owners unsichtbar';
  select count(*) into n from public.orders where id = v_order;      assert n = 0, '8: Mitglied sieht Owner-Auftrag';
  select count(*) into n from public.events where order_id = v_order; assert n = 0, '9: Mitglied sieht Termin des Owner-Auftrags';
  select count(*) into n from public.tasks where id = v_task;        assert n = 0, '10: Mitglied sieht Owner-Aufgabe';
  select count(*) into n from public.chat_search('Geheim');          assert n = 0, '11: Suche findet Owner-Nachricht';
  assert coalesce((select last_body from public.chat_list() where id = v_central), '') not like 'Geheim%', '12: Vorschau zeigt Owner-Nachricht';

  -- Erwähnte Person sieht die Nachricht
  perform set_config('request.jwt.claims', json_build_object('sub', v_m2, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  select count(*) into n from public.messages where id = v_msg;      assert n = 1, '13: Erwähnte Person sieht Nachricht nicht';

  -- Administrator sieht alles
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  select count(*) into n from public.messages where id = v_msg;      assert n = 1, '14: Admin sieht Owner-Nachricht nicht';
  select count(*) into n from public.orders where id = v_order;      assert n = 1, '15: Admin sieht Owner-Auftrag nicht';
  select count(*) into n from public.tasks where id = v_task;        assert n = 1, '16: Admin sieht Owner-Aufgabe nicht';
  select count(*) into n from public.task_comments where task_id = v_task; assert n = 1, '17: Admin sieht Owner-Kommentar nicht';
  execute 'reset role';

  -- Markieren: Mitglied ins Team / als Zuständige
  insert into public.order_members (order_id, user_id) values (v_order, v_m1);
  insert into public.task_assignees (task_id, user_id) values (v_task, v_m1);
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  select count(*) into n from public.orders where id = v_order;      assert n = 1, '18: Teammitglied sieht Owner-Auftrag nicht';
  select count(*) into n from public.tasks where id = v_task;        assert n = 1, '19: Zugewiesene sieht Owner-Aufgabe nicht';
  select count(*) into n from public.task_comments where task_id = v_task; assert n = 1, '20: Zugewiesene sieht Owner-Kommentar nicht';
  execute 'reset role';

  -- Benachrichtigungen: Owner-Auftrag nicht an normale Mitglieder (außer Team), Direktnachricht schon
  assert not exists (select 1 from public.notifications where user_id = v_m2 and kind = 'auftrag_neu' and link = '/auftraege/' || v_order), '21: Mitglied über Owner-Auftrag benachrichtigt';
  assert exists (select 1 from public.notifications where user_id = v_m1 and kind = 'nachricht' and link = '/chat/' || v_dm), '22: Direktnachricht nicht gemeldet';

  raise exception 'ALLE_TESTS_BESTANDEN';
end $$;
