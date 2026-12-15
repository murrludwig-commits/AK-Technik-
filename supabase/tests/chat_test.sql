-- Datenbanktest Phase 5 (Chat und Benachrichtigungen). Wird zurückgerollt (ALLE_TESTS_BESTANDEN).
do $$
declare
  v_o uuid; v_a uuid := gen_random_uuid(); v_m uuid := gen_random_uuid(); v_m2 uuid := gen_random_uuid(); v_b uuid := gen_random_uuid();
  v_z uuid; v_d uuid; v_d2 uuid; v_g uuid; v_k uuid; v_msg uuid; v_msg2 uuid; v_ok boolean; v_n int; v_t uuid; v_team uuid; v_path text;
begin
  select id into v_o from public.profiles where is_owner;
  if v_o is null then v_o := gen_random_uuid(); insert into auth.users (id, email) values (v_o, 'o@test.invalid'); end if;
  insert into auth.users (id, email) values (v_a, 'ca@test.invalid'), (v_m, 'cm@test.invalid'), (v_m2, 'cm2@test.invalid'), (v_b, 'cb@test.invalid');
  update public.profiles set first_name = 'Anna', last_name = 'Admin' where id = v_a;
  update public.profiles set first_name = 'Max', last_name = 'Muster', class_level = 8, class_label = 'B' where id = v_m;
  update public.profiles set first_name = 'Mia', last_name = 'Meier', class_level = 8, class_label = 'b' where id = v_m2;
  update public.profiles set first_name = 'Ben', last_name = 'Besuch' where id = v_b;
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated')::text, true);
  perform public.admin_set_status(v_a, 'active');
  perform public.admin_set_role(v_a, (select id from public.roles where key = 'admin'));
  perform public.admin_set_status(v_m, 'active');
  perform public.admin_set_status(v_m2, 'active');
  perform public.admin_set_status(v_b, 'active');
  perform public.admin_set_role(v_b, (select id from public.roles where key = 'besucher'));
  delete from public.notifications where user_id in (v_a, v_m, v_m2, v_b);

  -- 1) Zentraler Chat: alle mit chat.use, Besucher nicht
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_z := public.chat_for('zentral', null);
  v_msg := public.chat_send(v_z, 'Hallo zusammen @Mia Meier', null, null);
  assert (select mentions = array[v_m2] from public.messages where id = v_msg), '1: Erwähnung nicht erkannt';
  assert (select count(*) = 1 from public.notifications where user_id = v_m2 and kind = 'erwaehnung'), '1: Erwähnung nicht gemeldet';
  assert (select count(*) = 0 from public.notifications where user_id = v_a and kind = 'nachricht'), '1: Zentralchat meldet jede Nachricht';
  perform set_config('request.jwt.claims', json_build_object('sub', v_b, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.chat_send(v_z, 'Hi', null, null); exception when others then v_ok := true; end;
  assert v_ok, '1: Besucher konnte schreiben';

  -- 2) Einzelchat: nur die beiden; zweites Öffnen liefert denselben Chat; Meldung wird zusammengefasst
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_d := public.chat_open_direct(v_m2);
  perform set_config('request.jwt.claims', json_build_object('sub', v_m2, 'role', 'authenticated')::text, true);
  v_d2 := public.chat_open_direct(v_m);
  assert v_d = v_d2, '2: Einzelchat doppelt';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  perform public.chat_send(v_d, 'Eins', null, null);
  v_msg2 := public.chat_send(v_d, 'Zwei', null, null);
  assert (select count(*) = 1 from public.notifications where user_id = v_m2 and kind = 'nachricht' and read_at is null), '2: Meldungen nicht zusammengefasst';
  assert (select body like '%Zwei' from public.notifications where user_id = v_m2 and kind = 'nachricht'), '2: Meldung nicht aktualisiert';
  assert not public.user_can_access_conversation(v_a, v_d), '2: Admin sieht fremden Einzelchat';

  -- 3) Ungelesen, gelesen, stumm (im Test geschieht alles im selben Augenblick → Lesestand zurückdatieren)
  update public.conversation_members set last_read_at = now() - interval '1 minute' where conversation_id = v_d and user_id = v_m2;
  perform set_config('request.jwt.claims', json_build_object('sub', v_m2, 'role', 'authenticated')::text, true);
  assert (select unread = 2 from public.chat_list() where id = v_d), '3: Ungelesen falsch';
  perform public.chat_mark_read(v_d);
  assert (select unread = 0 from public.chat_list() where id = v_d), '3: Gelesen falsch';
  assert (select read_at is not null from public.notifications where user_id = v_m2 and kind = 'nachricht'), '3: Meldung nicht gelesen';
  perform public.chat_set_muted(v_d, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  perform public.chat_send(v_d, 'Drei', null, null);
  assert (select count(*) = 0 from public.notifications where user_id = v_m2 and kind = 'nachricht' and read_at is null), '3: Stumm gilt nicht';

  -- 4) Bearbeiten/Löschen nur eigene; Admin mit messages.manage darf löschen (protokolliert)
  perform set_config('request.jwt.claims', json_build_object('sub', v_m2, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.chat_edit(v_msg2, 'X'); exception when others then v_ok := true; end;
  assert v_ok, '4: Fremde Nachricht bearbeitet';
  v_ok := false; begin perform public.chat_delete(v_msg); exception when others then v_ok := true; end;
  assert v_ok, '4: Fremde Nachricht gelöscht';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  perform public.chat_edit(v_msg2, 'Zwei (korrigiert)');
  assert (select edited_at is not null and body = 'Zwei (korrigiert)' from public.messages where id = v_msg2), '4: Bearbeiten falsch';
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  perform public.chat_delete(v_msg);
  assert (select deleted_at is not null and body = '' from public.messages where id = v_msg), '4: Löschen falsch';
  assert exists (select 1 from public.audit_log where action = 'message.delete' and entity_id = v_msg::text), '4: Löschen nicht protokolliert';

  -- 5) Gruppen: nur Admin fügt hinzu; Verlassen geht
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_g := public.chat_create_group('Lichtcrew', array[v_m2]);
  assert public.user_can_access_conversation(v_m2, v_g), '5: Mitglied fehlt';
  assert exists (select 1 from public.notifications where user_id = v_m2 and link = '/chat/' || v_g), '5: Gruppe nicht gemeldet';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m2, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.chat_group_member(v_g, v_a, false); exception when others then v_ok := true; end;
  assert v_ok, '5: Nicht-Admin fügte hinzu';
  perform public.chat_group_member(v_g, v_m2, true);
  assert not public.user_can_access_conversation(v_m2, v_g), '5: Verlassen ging nicht';

  -- 6) Klassenchat: 8B und 8b sind dieselbe Klasse
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_k := public.chat_for('klasse', null);
  assert public.user_can_access_conversation(v_m2, v_k) and not public.user_can_access_conversation(v_a, v_k), '6: Klassenchat falsch';

  -- 7) Dateipfad nur im eigenen Chat-Ordner
  v_ok := false; begin perform public.chat_send(v_k, '', null, jsonb_build_object('path', v_d || '/' || v_m || '/a.pdf')); exception when others then v_ok := true; end;
  assert v_ok, '7: Fremder Pfad akzeptiert';
  v_path := v_k || '/' || v_m || '/plan.pdf';
  perform public.chat_send(v_k, '', null, jsonb_build_object('path', v_path, 'name', 'plan.pdf', 'mime', 'application/pdf', 'size', 1234));
  assert (select last_body = '📎 plan.pdf' from public.chat_list() where id = v_k), '7: Datei-Vorschau falsch';

  -- 8) Automatische Meldungen: Aufgabe zugewiesen; Einstellungen abschaltbar
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  v_t := public.save_task(null, '{"title":"Kabel prüfen"}', array[v_m]);
  assert exists (select 1 from public.notifications where user_id = v_m and kind = 'aufgabe' and link = '/aufgaben/' || v_t), '8: Aufgabe nicht gemeldet';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m2, 'role', 'authenticated')::text, true);
  perform public.notification_setting('aufgabe', false);
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  v_t := public.save_task(null, '{"title":"Mikros zählen"}', array[v_m2]);
  assert not exists (select 1 from public.notifications where user_id = v_m2 and kind = 'aufgabe'), '8: Abgeschaltete Art gemeldet';

  -- 9) Systemmitteilung nur mit messages.manage
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.send_system_message('Test', ''); exception when others then v_ok := true; end;
  assert v_ok, '9: Mitglied sendete Systemmitteilung';
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  v_n := public.send_system_message('Probe morgen', 'Treffpunkt Aula');
  assert v_n >= 3 and exists (select 1 from public.notifications where user_id = v_m and kind = 'system'), '9: Systemmitteilung fehlt';

  -- 10) RLS: fremde Chats und Meldungen unsichtbar; Suche nur in eigenen Chats
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into v_n from public.messages where conversation_id = v_d;
  assert v_n = 0, '10: Admin liest fremden Einzelchat';
  select count(*) into v_n from public.notifications where user_id <> v_a;
  assert v_n = 0, '10: Fremde Meldungen sichtbar';
  select count(*) into v_n from public.chat_search('Drei');
  assert v_n = 0, '10: Suche findet fremde Nachrichten';
  v_ok := false; begin insert into public.messages (conversation_id, body) values (v_z, 'direkt'); exception when others then v_ok := true; end;
  assert v_ok, '10: Direktes Schreiben erlaubt';
  execute 'reset role';

  raise exception 'ALLE_TESTS_BESTANDEN';
end;
$$;
