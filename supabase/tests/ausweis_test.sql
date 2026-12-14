-- Datenbanktest „Mein Ausweis“. Wird vollständig zurückgerollt (ALLE_TESTS_BESTANDEN). Erwartet leere Datenbank.
do $$
declare
  v_o uuid := gen_random_uuid(); v_a uuid := gen_random_uuid(); v_m uuid := gen_random_uuid(); v_p uuid := gen_random_uuid();
  v_t jsonb; v_r jsonb; v_ok boolean; v_old text;
begin
  assert not exists (select 1 from public.profiles), 'Test erwartet eine leere Datenbank';
  insert into auth.users (id, email) values (v_o, 'o@test.invalid'), (v_a, 'a@test.invalid'), (v_m, 'm@test.invalid'), (v_p, 'p@test.invalid');
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated')::text, true);
  perform public.admin_set_status(v_a, 'active');
  perform public.admin_set_role(v_a, (select id from public.roles where key = 'admin'));
  perform public.admin_set_status(v_m, 'active');
  update public.profiles set graduation_year = extract(year from current_date)::int + 1 where id = v_m;

  -- 1) Ausweis nur für aktive Konten
  perform set_config('request.jwt.claims', json_build_object('sub', v_p, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.issue_badge_token(); exception when others then v_ok := true; end;
  assert v_ok, '1: Wartendes Konto bekam Ausweis';

  -- 2) Mitglied erhält Kennung, darf aber selbst nicht prüfen
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_t := public.issue_badge_token();
  assert (v_t->>'token') ~ '^[0-9a-f]{32}$', '2: Kennung falsch';
  v_ok := false; begin perform public.check_badge(v_t->>'token'); exception when others then v_ok := true; end;
  assert v_ok, '2: Mitglied konnte Ausweise prüfen';

  -- 3) Admin prüft: gültig, mit Daten
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  v_r := public.check_badge(v_t->>'token');
  assert (v_r->>'valid')::boolean and v_r->>'member_number' is not null, '3: Gültiger Ausweis abgelehnt: ' || v_r::text;
  assert (v_r->>'valid_until')::date = make_date(extract(year from current_date)::int + 1, 7, 31), '3: Gültigkeit falsch';

  -- 4) Unbekannter Code
  v_r := public.check_badge('00000000000000000000000000000000');
  assert not (v_r->>'valid')::boolean, '4: Unbekannter Code gültig';

  -- 5) Abgelaufener Code (Screenshot)
  update public.badge_tokens set expires_at = now() - interval '1 second' where user_id = v_m;
  v_r := public.check_badge(v_t->>'token');
  assert not (v_r->>'valid')::boolean and v_r->>'reason' like 'Code abgelaufen%', '5: Abgelaufener Code gültig';

  -- 6) Gesperrtes Konto: alte Kennung ungültig
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_t := public.issue_badge_token();
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated')::text, true);
  perform public.admin_set_status(v_m, 'blocked');
  v_r := public.check_badge(v_t->>'token');
  assert not (v_r->>'valid')::boolean and v_r->>'reason' = 'Konto gesperrt.', '6: Gesperrter Ausweis gültig';

  -- 7) Abgelaufene Mitgliedschaft, Owner dauerhaft gültig
  perform public.admin_set_status(v_m, 'active');
  update public.profiles set graduation_year = 2020 where id = v_m;
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_t := public.issue_badge_token();
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated')::text, true);
  v_r := public.check_badge(v_t->>'token');
  assert v_r->>'reason' = 'Ausweis abgelaufen.', '7: Abgelaufene Mitgliedschaft gültig';
  v_t := public.issue_badge_token();
  v_r := public.check_badge(v_t->>'token');
  assert (v_r->>'valid')::boolean and v_r->>'valid_until' is null, '7: Owner-Ausweis ungültig';

  -- 8) Scans protokolliert; Profilfoto nur im eigenen Ordner
  assert (select count(*) from public.badge_scans) = 6, '8: Scanprotokoll unvollständig';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.set_own_avatar(v_o::text || '/x.png'); exception when others then v_ok := true; end;
  assert v_ok, '8: Fremder Fotopfad erlaubt';
  perform public.set_own_avatar(v_m::text || '/foto.png');

  raise exception 'ALLE_TESTS_BESTANDEN';
end;
$$;
