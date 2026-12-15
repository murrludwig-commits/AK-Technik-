-- Datenbanktest: Erinnerungen, Wissenssuche, Signalpult-Code. Wird zurückgerollt (ALLE_TESTS_BESTANDEN).
do $$
declare
  v_o uuid; v_a uuid := gen_random_uuid(); v_m uuid := gen_random_uuid(); v_b uuid := gen_random_uuid(); v_ord uuid; v_ev uuid; v_r uuid; v_n int; v_ok boolean; v_doc uuid;
  v_desc text := 'Die Phantomspeisung am Mischpult muss für die Kondensatormikrofone eingeschaltet sein.';
begin
  select id into v_o from public.profiles where is_owner;
  if v_o is null then v_o := gen_random_uuid(); insert into auth.users (id, email) values (v_o, 'o@test.invalid'); end if;
  insert into auth.users (id, email) values (v_a, 'ra@test.invalid'), (v_m, 'rm@test.invalid'), (v_b, 'rb@test.invalid');
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated')::text, true);
  perform public.admin_set_status(v_a, 'active');
  perform public.admin_set_role(v_a, (select id from public.roles where key = 'admin'));
  perform public.admin_set_status(v_m, 'active');
  perform public.admin_set_status(v_b, 'active');
  perform public.admin_set_role(v_b, (select id from public.roles where key = 'besucher'));

  -- 1) Auftrag in 10 Tagen → 3 Standard-Erinnerungen; nach Verschieben auf in 2 Std. bleibt nur die 1-Stunden-Erinnerung
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  v_ord := public.save_order(null, jsonb_build_object('title', 'Testkonzert', 'starts_at', now() + interval '10 days', 'ends_at', now() + interval '10 days 2 hours', 'description', v_desc));
  assert (select count(*) = 3 from public.reminders where order_id = v_ord and auto), '1: nicht 3 Erinnerungen';
  perform public.save_order(v_ord, jsonb_build_object('title', 'Testkonzert', 'starts_at', now() + interval '2 hours', 'ends_at', now() + interval '4 hours', 'description', v_desc));
  assert (select count(*) = 1 from public.reminders where order_id = v_ord and sent_at is null), '1: Verschieben falsch';

  -- 2) Fällige Erinnerung geht an das Team
  insert into public.order_members (order_id, user_id) values (v_ord, v_m);
  update public.reminders set remind_at = now() - interval '1 minute' where order_id = v_ord;
  delete from public.notifications where user_id in (v_a, v_m);
  v_n := public.process_due_reminders();
  assert v_n >= 1, '2: nichts verschickt';
  assert exists (select 1 from public.notifications where user_id = v_m and kind = 'erinnerung' and title like 'Erinnerung: Testkonzert%'), '2: Team nicht erinnert';

  -- 3) Private Erinnerung; Mitglied nicht „an alle“; keine Vergangenheit; Admin darf fremde private nicht löschen
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_r := public.save_reminder(null, jsonb_build_object('title', 'Kabel mitbringen', 'remind_at', now() + interval '1 day'));
  assert (select audience = 'ich' from public.reminders where id = v_r), '3: Standard nicht ich';
  v_ok := false; begin perform public.save_reminder(null, jsonb_build_object('title', 'X', 'remind_at', now() + interval '1 day', 'audience', 'alle')); exception when others then v_ok := true; end;
  assert v_ok, '3: Mitglied durfte an alle senden';
  v_ok := false; begin perform public.save_reminder(null, jsonb_build_object('title', 'X', 'remind_at', now() - interval '1 day')); exception when others then v_ok := true; end;
  assert v_ok, '3: Vergangenheit erlaubt';
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.delete_reminder(v_r); exception when others then v_ok := true; end;
  assert v_ok, '3: Fremde private Erinnerung gelöscht';

  -- 4) Abgebrochener Auftrag: offene Erinnerungen weg
  v_ord := public.save_order(null, jsonb_build_object('title', 'Abbruchtest', 'starts_at', now() + interval '10 days', 'ends_at', now() + interval '10 days 1 hour'));
  perform public.set_order_status(v_ord, 'abgebrochen');
  assert not exists (select 1 from public.reminders where order_id = v_ord and sent_at is null), '4: Erinnerungen nicht entfernt';

  -- 5) Termin ohne Auftrag in 3 Tagen → 1 Tag und 1 Stunde vorher
  v_ev := public.save_event(null, jsonb_build_object('calendar_key', 'ak', 'title', 'Probe', 'kind', 'probe', 'starts_at', now() + interval '3 days', 'ends_at', now() + interval '3 days 1 hour'), '{}');
  assert (select count(*) = 2 from public.reminders where event_id = v_ev), '5: Termin-Erinnerungen falsch';

  -- 6) Suche mit markierter Fundstelle in Anleitung und Auftrag; Besucher findet nichts
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated')::text, true);
  v_doc := public.save_knowledge_doc('Anleitung Mischpult', null, 'text/plain', 10, 'Kapitel 3: Die Phantomspeisung (48 Volt) wird mit dem Schalter P48 eingeschaltet. Dynamische Mikrofone brauchen sie nicht.');
  assert (select count(*) >= 2 from public.search_knowledge('Phantomspeisung')), '6: Suche findet nicht beides';
  assert (select bool_and(snippet like '%«Phantomspeisung»%') from public.search_knowledge('Phantomspeisung')), '6: Fundstelle nicht markiert';
  perform set_config('request.jwt.claims', json_build_object('sub', v_b, 'role', 'authenticated')::text, true);
  assert (select count(*) = 0 from public.search_knowledge('Phantomspeisung')), '6: Besucher sieht Fundstellen';

  -- 7) Signalpult-Code nur mit sound.control; Betriebsart nur mit ai.manage
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated')::text, true);
  perform public.ai_save_extras('befehle', 'abcdefghij12-1234');
  assert public.signalpult_code() = 'abcdefghij12-1234', '7: Owner sieht Code nicht';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  assert public.signalpult_code() is null, '7: Mitglied sieht Code';
  v_ok := false; begin perform public.ai_save_extras('ki', ''); exception when others then v_ok := true; end;
  assert v_ok, '7: Mitglied änderte Betriebsart';

  -- 8) RLS: fremde private Erinnerungen unsichtbar
  execute 'set local role authenticated';
  select count(*) into v_n from public.reminders where created_by = v_a and order_id is null and event_id is null;
  assert v_n = 0, '8: fremde private Erinnerungen sichtbar';
  execute 'reset role';
  raise exception 'ALLE_TESTS_BESTANDEN';
end;
$$;
