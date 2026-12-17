-- Datenbanktest Anwesenheit & Stunden. Wird zurückgerollt (ALLE_TESTS_BESTANDEN).
do $$
declare
  v_o uuid; v_a uuid := gen_random_uuid(); v_m uuid := gen_random_uuid(); v_n uuid := gen_random_uuid(); v_h uuid := gen_random_uuid();
  v_p uuid := gen_random_uuid(); v_ord uuid; v_ord2 uuid; v_task uuid; v_ok boolean; v_d date := (now() at time zone 'Europe/Berlin')::date;
  r record;
begin
  select id into v_o from public.profiles where is_owner;
  if v_o is null then v_o := gen_random_uuid(); insert into auth.users (id, email) values (v_o, 'o@test.invalid'); end if;
  insert into auth.users (id, email) values (v_a, 'sa@test.invalid'), (v_m, 'sm@test.invalid'), (v_n, 'sn@test.invalid'),
                                           (v_h, 'sh@test.invalid'), (v_p, 'sp@test.invalid');
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated')::text, true);
  perform public.admin_set_status(v_a, 'active');
  perform public.admin_set_role(v_a, (select id from public.roles where key = 'admin'));
  perform public.admin_set_status(v_m, 'active');
  perform public.admin_set_status(v_n, 'active');
  perform public.admin_set_status(v_h, 'active');
  update public.profiles set first_name = 'Mia', last_name = 'Stunde' where id = v_m;
  update public.profiles set first_name = 'Nils', last_name = 'Stunde' where id = v_n;
  update public.profiles set first_name = 'Hanna', last_name = 'Versteckt', hidden_from_member_list = true where id = v_h;

  -- Auftrag: Aufbau 1 h vorher, Veranstaltung 2 h, Abbau 30 min → 3,5 h; Leitung M, Team N + H
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  v_ord := public.save_order(null, jsonb_build_object('title', 'Stundentest', 'lead_id', v_m,
            'setup_from', now() - interval '4 hours', 'starts_at', now() - interval '3 hours',
            'ends_at', now() - interval '1 hour', 'teardown_until', now() - interval '30 minutes'));
  perform public.set_order_member(v_ord, v_n, 'Ton', false);
  perform public.set_order_member(v_ord, v_h, 'Licht', false);
  perform public.set_order_status(v_ord, 'abgeschlossen');

  -- 1) Automatische Stunden für Team und Leitung
  assert (select hours from public.order_members where order_id = v_ord and user_id = v_n) = 3.5, '1: N hat keine 3,5 h';
  assert (select hours_auto from public.order_members where order_id = v_ord and user_id = v_n), '2: nicht als automatisch markiert';
  assert (select task from public.order_members where order_id = v_ord and user_id = v_m) = 'Leitung', '3: Leitung nicht eingetragen';

  -- 4) Korrektur im Abschlussbericht: N 5 h, nicht mehr automatisch; > 24 abgelehnt
  perform public.save_order_report(v_ord, 'ok', '', jsonb_build_object(v_n::text, '5'));
  assert (select hours = 5 and not hours_auto from public.order_members where order_id = v_ord and user_id = v_n), '4: Korrektur fehlt';
  v_ok := false; begin perform public.save_order_report(v_ord, 'ok', '', jsonb_build_object(v_n::text, '30')); exception when others then v_ok := true; end;
  assert v_ok, '5: 30 h akzeptiert';

  -- 6) Zweiter Auftrag ohne Abschluss zählt nicht
  v_ord2 := public.save_order(null, jsonb_build_object('title', 'Offen', 'starts_at', now() - interval '2 hours', 'ends_at', now() - interval '1 hour'));
  perform public.set_order_member(v_ord2, v_m, null, false);

  -- Aufgabenzeit für M: 90 Minuten
  insert into public.tasks (title, created_by) values ('Kabel prüfen', v_a) returning id into v_task;
  insert into public.task_time (task_id, user_id, minutes, worked_on) values (v_task, v_m, 90, v_d);

  -- 7) Rangliste als normales Mitglied N: N 5 h Platz 1, M 3,5 + 1,5 = 5 h ebenfalls Platz 1, H und Owner unsichtbar
  perform set_config('request.jwt.claims', json_build_object('sub', v_n, 'role', 'authenticated')::text, true);
  select * into r from public.hours_ranking(v_d - 1, v_d) where user_id = v_m;
  assert r.gesamt = 5 and r.auftraege = 1 and r.stunden_aufgaben = 1.5 and r.platz = 1, '7: M falsch: ' || row_to_json(r)::text;
  assert (select platz from public.hours_ranking(v_d - 1, v_d) where user_id = v_n) = 1, '8: Gleichstand falsch';
  assert not exists (select 1 from public.hours_ranking(v_d - 1, v_d) where user_id = v_h), '9: Ausgeblendete Person sichtbar';
  -- 10) Admin sieht auch ausgeblendete Personen
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  assert exists (select 1 from public.hours_ranking(v_d - 1, v_d) where user_id = v_h), '10: Admin sieht H nicht';
  -- 11) Ausgeblendete Person sieht sich selbst
  perform set_config('request.jwt.claims', json_build_object('sub', v_h, 'role', 'authenticated')::text, true);
  assert exists (select 1 from public.hours_ranking(v_d - 1, v_d) where user_id = v_h), '11: H sieht sich nicht';

  -- 12) Einzelnachweis: eigener ja, fremder nur Admin
  perform set_config('request.jwt.claims', json_build_object('sub', v_n, 'role', 'authenticated')::text, true);
  assert (select count(*) from public.hours_detail(v_n, v_d - 1, v_d)) = 1, '12: eigener Nachweis fehlt';
  v_ok := false; begin perform * from public.hours_detail(v_m, v_d - 1, v_d); exception when others then v_ok := true; end;
  assert v_ok, '13: Fremder Nachweis sichtbar';

  -- 14) Nicht freigeschaltete Person darf die Rangliste nicht sehen
  perform set_config('request.jwt.claims', json_build_object('sub', v_p, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform * from public.hours_ranking(v_d - 1, v_d); exception when others then v_ok := true; end;
  assert v_ok, '14: Wartende Person sieht Rangliste';

  raise exception 'ALLE_TESTS_BESTANDEN';
end;
$$;
