-- Datenbanktest Phase 4 (Aufgaben und Teams). Wird zurückgerollt (ALLE_TESTS_BESTANDEN).
-- Funktioniert mit leerer Datenbank oder mit vorhandenem Owner.
do $$
declare
  v_o uuid; v_st uuid := gen_random_uuid(); v_m uuid := gen_random_uuid(); v_m2 uuid := gen_random_uuid(); v_b uuid := gen_random_uuid();
  v_team uuid; v_t uuid; v_t2 uuid; v_rec uuid; v_c uuid; v_ok boolean; v_n int;
begin
  select id into v_o from public.profiles where is_owner;
  if v_o is null then v_o := gen_random_uuid(); insert into auth.users (id, email) values (v_o, 'o@test.invalid'); end if;
  insert into auth.users (id, email) values (v_st, 'ts@test.invalid'), (v_m, 'tm@test.invalid'), (v_m2, 'tm2@test.invalid'), (v_b, 'tb@test.invalid');
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated')::text, true);
  perform public.admin_set_status(v_st, 'active');
  perform public.admin_set_role(v_st, (select id from public.roles where key = 'mitarbeiter'));
  perform public.admin_set_status(v_m, 'active');
  perform public.admin_set_status(v_m2, 'active');
  perform public.admin_set_status(v_b, 'active');
  perform public.admin_set_role(v_b, (select id from public.roles where key = 'besucher'));

  -- 1) Mitglied darf nicht anlegen, Mitarbeiter schon; Zuweisung setzt „angenommen“
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.save_task(null, '{"title":"X"}', '{}'); exception when others then v_ok := true; end;
  assert v_ok, '1: Mitglied konnte Aufgabe anlegen';
  perform set_config('request.jwt.claims', json_build_object('sub', v_st, 'role', 'authenticated')::text, true);
  v_t := public.save_task(null, jsonb_build_object('title', 'Akkus laden', 'due_at', '2027-03-09T18:00+01', 'needs_approval', true, 'responsible_id', v_st), array[v_m]);
  assert (select task_number ~ '^T-\d{5}$' and status = 'angenommen' from public.tasks where id = v_t), '1: Aufgabe falsch';

  -- 2) Zugewiesenes Mitglied arbeitet: Checkliste → Fortschritt, Zeit, Kommentar
  perform public.task_checklist_add(v_t, 'Sender');
  perform public.task_checklist_add(v_t, 'Empfänger');
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  perform public.task_checklist_toggle((select id from public.task_checklist where task_id = v_t and text = 'Sender'), true);
  assert (select progress = 50 and status = 'in_bearbeitung' from public.tasks where id = v_t), '2: Fortschritt falsch';
  perform public.task_log_time(v_t, 45, 'Akkus', null);
  perform public.task_comment(v_t, 'Zwei Akkus fehlen');
  -- Fremdes Mitglied darf nicht bearbeiten, aber kommentieren (sieht Aufgaben)
  perform set_config('request.jwt.claims', json_build_object('sub', v_m2, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.set_task_status(v_t, 'erledigt'); exception when others then v_ok := true; end;
  assert v_ok, '2: Fremdes Mitglied konnte Status ändern';
  perform public.task_comment(v_t, 'Ich habe noch welche');

  -- 3) Erledigt mit Abnahme: erst nach Abnahme; Mitglied darf nicht abnehmen
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  perform public.set_task_status(v_t, 'erledigt');
  assert (select progress = 100 and approved_at is null from public.tasks where id = v_t), '3: Erledigt falsch';
  v_ok := false; begin perform public.approve_task(v_t); exception when others then v_ok := true; end;
  assert v_ok, '3: Bearbeiter konnte selbst abnehmen';
  perform set_config('request.jwt.claims', json_build_object('sub', v_st, 'role', 'authenticated')::text, true);
  perform public.approve_task(v_t);
  assert (select approved_by = v_st from public.tasks where id = v_t), '3: Abnahme fehlt';

  -- 4) Freiwillige: übernehmen, Höchstzahl, nicht doppelt
  v_t2 := public.save_task(null, '{"title":"Kabel wickeln","open_for_volunteers":true,"max_volunteers":1}', '{}');
  assert (select status = 'offen' from public.tasks where id = v_t2), '4: Status nicht offen';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m2, 'role', 'authenticated')::text, true);
  perform public.volunteer_task(v_t2);
  assert (select status = 'angenommen' from public.tasks where id = v_t2), '4: Übernahme ändert Status nicht';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.volunteer_task(v_t2); exception when others then v_ok := true; end;
  assert v_ok, '4: Höchstzahl überschritten';
  perform set_config('request.jwt.claims', json_build_object('sub', v_b, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.volunteer_task(v_t2); exception when others then v_ok := true; end;
  assert v_ok, '4: Besucher konnte übernehmen';

  -- 5) Übergabe und Vertretung
  perform set_config('request.jwt.claims', json_build_object('sub', v_m2, 'role', 'authenticated')::text, true);
  perform public.handover_task(v_t2, v_m, false);
  assert not exists (select 1 from public.task_assignees where task_id = v_t2 and user_id = v_m2), '5: Übergabe ließ Absender drin';
  assert exists (select 1 from public.task_assignees where task_id = v_t2 and user_id = v_m), '5: Empfänger fehlt';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  perform public.handover_task(v_t2, v_m2, true);
  assert (select substitute_for = v_m from public.task_assignees where task_id = v_t2 and user_id = v_m2), '5: Vertretung fehlt';
  assert exists (select 1 from public.task_assignees where task_id = v_t2 and user_id = v_m), '5: Vertretene Person entfernt';

  -- 6) Wiederkehrende Aufgabe erzeugt beim Erledigen die nächste (eine Woche später)
  perform set_config('request.jwt.claims', json_build_object('sub', v_st, 'role', 'authenticated')::text, true);
  v_rec := public.save_task(null, '{"title":"Wöchentliche Gerätekontrolle","recurrence":"woechentlich","due_at":"2027-03-05T14:00+01"}', array[v_m]);
  perform public.task_checklist_add(v_rec, 'Mikros prüfen');
  perform public.set_task_status(v_rec, 'erledigt');
  select count(*) into v_n from public.tasks where title = 'Wöchentliche Gerätekontrolle';
  assert v_n = 2, '6: Keine Wiederholung angelegt';
  assert exists (select 1 from public.tasks where title = 'Wöchentliche Gerätekontrolle' and status = 'offen' and due_at = '2027-03-12T14:00+01'), '6: Fälligkeit falsch';
  assert exists (select 1 from public.task_checklist c join public.tasks t on t.id = c.task_id where t.title = 'Wöchentliche Gerätekontrolle' and t.status = 'offen' and not c.done), '6: Checkliste nicht übernommen';

  -- 7) Teams: Teammitglied darf Teamaufgabe bearbeiten
  v_team := public.save_team(null, 'Team Licht', 'Licht und Bühne');
  perform public.set_team_member(v_team, v_m2, true, false);
  v_c := public.save_task(null, jsonb_build_object('title', 'Scheinwerfer ausrichten', 'team_id', v_team), '{}');
  perform set_config('request.jwt.claims', json_build_object('sub', v_m2, 'role', 'authenticated')::text, true);
  perform public.set_task_progress(v_c, 30);
  assert (select progress = 30 and status = 'in_bearbeitung' from public.tasks where id = v_c), '7: Teammitglied konnte nicht arbeiten';
  v_ok := false; begin perform public.set_task_status(v_c, 'abgebrochen'); exception when others then v_ok := true; end;
  assert v_ok, '7: Mitglied konnte abbrechen';

  -- 8) RLS: Besucher sieht keine Aufgaben, Mitglieder schon
  perform set_config('request.jwt.claims', json_build_object('sub', v_b, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into v_n from public.tasks;
  assert v_n = 0, '8: Besucher sieht Aufgaben';
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into v_n from public.tasks;
  assert v_n >= 4, '8: Mitglied sieht Aufgaben nicht';
  execute 'reset role';

  -- 9) Verlauf
  assert (select count(*) from public.task_history where task_id = v_t) >= 8, '9: Verlauf unvollständig';

  raise exception 'ALLE_TESTS_BESTANDEN';
end;
$$;
