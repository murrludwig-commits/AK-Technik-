-- Datenbanktest Phase 3 (Aufträge und Kalender). Wird vollständig zurückgerollt (ALLE_TESTS_BESTANDEN).
do $$
declare
  v_o uuid := gen_random_uuid(); v_st uuid := gen_random_uuid(); v_m uuid := gen_random_uuid(); v_b uuid := gen_random_uuid();
  v_a uuid; v_b2 uuid; v_mic uuid; v_res uuid; v_c uuid; v_ev uuid; v_dup uuid;
  v_ok boolean; v_n int; v_conf jsonb;
begin
  assert not exists (select 1 from public.profiles), 'Test erwartet eine leere Datenbank';
  insert into auth.users (id, email, raw_user_meta_data) values
    (v_o, 'o@test.invalid', '{"first_name":"Olga"}'), (v_st, 's@test.invalid', '{"first_name":"Sam","last_name":"Staff"}'),
    (v_m, 'm@test.invalid', '{"first_name":"Mia"}'), (v_b, 'b@test.invalid', '{"first_name":"Ben"}');
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated')::text, true);
  perform public.admin_set_status(v_st, 'active');
  perform public.admin_set_role(v_st, (select id from public.roles where key = 'mitarbeiter'));
  perform public.admin_set_status(v_m, 'active');
  perform public.admin_set_status(v_b, 'active');
  perform public.admin_set_role(v_b, (select id from public.roles where key = 'besucher'));
  v_mic := public.save_item(null, '{"name":"Funkmikrofon"}');

  -- 1) Mitglied darf keine Aufträge anlegen; Mitarbeiter schon
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.save_order(null, '{"title":"X","starts_at":"2027-03-10T18:00+01","ends_at":"2027-03-10T21:00+01"}'); exception when others then v_ok := true; end;
  assert v_ok, '1: Mitglied konnte Auftrag anlegen';
  perform set_config('request.jwt.claims', json_build_object('sub', v_st, 'role', 'authenticated')::text, true);
  v_a := public.save_order(null, jsonb_build_object('title', 'Frühlingskonzert', 'location', 'Aula', 'lead_id', v_st,
          'starts_at', '2027-03-10T18:00+01', 'ends_at', '2027-03-10T21:00+01',
          'setup_from', '2027-03-10T14:00+01', 'teardown_until', '2027-03-10T23:00+01'));
  assert (select order_number ~ '^A-\d{5}$' and status = 'neu' from public.orders where id = v_a), '1: Auftrag falsch';

  -- 2) Kalender: Veranstaltung + Aufbau + Abbau automatisch
  assert (select count(*) from public.events where order_id = v_a) = 3, '2: Kalendereinträge fehlen';
  assert exists (select 1 from public.events where order_id = v_a and calendar_key = 'ak' and kind = 'aufbau'
                 and starts_at = '2027-03-10T14:00+01' and ends_at = '2027-03-10T18:00+01'), '2: Aufbau falsch';

  -- 3) Gerät reservieren: Zeitraum = Aufbau bis Abbau; zweiter Auftrag kollidiert
  v_res := public.reserve_for_order(v_a, v_mic, 1);
  assert (select period = tstzrange('2027-03-10T14:00+01', '2027-03-10T23:00+01', '[)') from public.reservations where id = v_res), '3: Zeitraum falsch';
  v_b2 := public.save_order(null, jsonb_build_object('title', 'Probe', 'location', 'aula',
          'starts_at', '2027-03-10T20:00+01', 'ends_at', '2027-03-10T22:00+01'));
  v_ok := false; begin perform public.reserve_for_order(v_b2, v_mic, 1); exception when others then v_ok := true; end;
  assert v_ok, '3: Doppelreservierung erlaubt';

  -- 4) Zeitänderung verschiebt Reservierung; Konflikt bei Verschiebung wird verhindert
  perform public.save_order(v_b2, jsonb_build_object('title', 'Probe', 'location', 'aula',
          'starts_at', '2027-03-11T20:00+01', 'ends_at', '2027-03-11T22:00+01'));
  perform public.reserve_for_order(v_b2, v_mic, 1);
  v_ok := false; begin
    perform public.save_order(v_b2, jsonb_build_object('title', 'Probe', 'starts_at', '2027-03-10T20:00+01', 'ends_at', '2027-03-10T22:00+01'));
  exception when others then v_ok := true; end;
  assert v_ok, '4: Verschiebung in Konflikt erlaubt';
  assert (select starts_at from public.orders where id = v_b2) = '2027-03-11T20:00+01', '4: Fehlgeschlagene Änderung nicht zurückgerollt';

  -- 5) Konflikte: gleiche Person, gleicher Ort, defektes Gerät
  perform public.set_order_member(v_b2, v_m, 'Ton', false);
  perform public.set_order_member(v_a, v_m, 'Licht', false);
  perform public.save_order(v_b2, jsonb_build_object('title', 'Probe', 'location', 'aula',
          'starts_at', '2027-03-11T20:00+01', 'ends_at', '2027-03-11T22:00+01'));
  -- (verschieben ohne Konflikt; danach Ort/Person-Konflikt über ein drittes Ereignis prüfen)
  v_c := public.save_order(null, jsonb_build_object('title', 'Lesung', 'location', 'AULA', 'lead_id', v_m,
          'starts_at', '2027-03-10T19:00+01', 'ends_at', '2027-03-10T20:00+01'));
  v_conf := public.order_conflicts(v_c);
  assert exists (select 1 from jsonb_array_elements(v_conf) e where e->>'art' = 'person'), '5: Personenkonflikt fehlt: ' || v_conf::text;
  assert exists (select 1 from jsonb_array_elements(v_conf) e where e->>'art' = 'ort'), '5: Ortskonflikt fehlt';
  perform public.set_item_condition(v_mic, 'defekt', null);
  v_conf := public.order_conflicts(v_a);
  assert exists (select 1 from jsonb_array_elements(v_conf) e where e->>'art' = 'geraet'), '5: Gerätekonflikt fehlt';

  -- 6) Checkliste: Teammitglied darf abhaken, Fremde nicht
  v_n := 0;
  perform public.checklist_add(v_a, 'Funkfrequenzen prüfen');
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  perform public.checklist_toggle((select id from public.order_checklist where order_id = v_a limit 1), true);
  assert (select done and done_by = v_m from public.order_checklist where order_id = v_a limit 1), '6: Abhaken fehlgeschlagen';
  perform set_config('request.jwt.claims', json_build_object('sub', v_b, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.checklist_toggle((select id from public.order_checklist where order_id = v_a limit 1), false); exception when others then v_ok := true; end;
  assert v_ok, '6: Besucher konnte abhaken';

  -- 7) RLS: Besucher sieht keine Aufträge, aber Kalender; Mitglied sieht Aufträge
  execute 'set local role authenticated';
  select count(*) into v_n from public.orders;
  assert v_n = 0, '7: Besucher sieht Aufträge';
  select count(*) into v_n from public.events;
  assert v_n > 0, '7: Besucher sieht Kalender nicht';
  execute 'reset role';

  -- 8) Status abgebrochen: Reservierungen frei, Termine als abgesagt markiert
  perform set_config('request.jwt.claims', json_build_object('sub', v_st, 'role', 'authenticated')::text, true);
  perform public.set_order_status(v_a, 'abgebrochen');
  assert (select cancelled_at is not null from public.reservations where id = v_res), '8: Reservierung nicht freigegeben';
  assert not exists (select 1 from public.events where order_id = v_a and not cancelled), '8: Termine nicht abgesagt';
  assert (select closed_at is not null from public.orders where id = v_a), '8: Abschlusszeit fehlt';

  -- 9) Duplizieren mit Team und Checkliste (unerledigt)
  v_dup := public.duplicate_order(v_a);
  assert (select title = 'Kopie: Frühlingskonzert' and status = 'neu' from public.orders where id = v_dup), '9: Kopie falsch';
  assert (select count(*) from public.order_members where order_id = v_dup) = 1, '9: Team nicht kopiert';
  assert not (select done from public.order_checklist where order_id = v_dup limit 1), '9: Checkliste nicht zurückgesetzt';

  -- 10) Termine: anlegen mit Teilnehmenden, Zusage; Auftragstermine nicht direkt änderbar
  v_ev := public.save_event(null, '{"calendar_key":"ak","title":"Teambesprechung","kind":"besprechung","starts_at":"2027-03-05T13:15+01","ends_at":"2027-03-05T14:00+01"}', array[v_m]);
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  perform public.respond_event(v_ev, 'zugesagt');
  assert (select response = 'zugesagt' from public.event_attendees where event_id = v_ev and user_id = v_m), '10: Zusage fehlt';
  v_ok := false; begin perform public.delete_event(v_ev); exception when others then v_ok := true; end;
  assert v_ok, '10: Mitglied konnte Termin löschen';
  perform set_config('request.jwt.claims', json_build_object('sub', v_st, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.delete_event((select id from public.events where order_id = v_dup limit 1)); exception when others then v_ok := true; end;
  assert v_ok, '10: Auftragstermin direkt gelöscht';

  -- 11) Verlauf
  assert (select count(*) from public.order_history where order_id = v_a) >= 6, '11: Verlauf unvollständig';

  raise exception 'ALLE_TESTS_BESTANDEN';
end;
$$;
