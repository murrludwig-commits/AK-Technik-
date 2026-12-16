-- Datenbanktest: E-Mail vorab freischalten. Wird zurückgerollt.
do $$
declare
  v_owner uuid := (select id from public.profiles where is_owner);
  v_m uuid := gen_random_uuid(); v_s uuid := gen_random_uuid(); v_l uuid := gen_random_uuid();
  v_x uuid := gen_random_uuid();
  v_mit uuid := (select id from public.roles where key = 'mitarbeiter');
  v_adm uuid := (select id from public.roles where key = 'admin');
  v_own uuid := (select id from public.roles where key = 'owner');
  v_id uuid; v_ok boolean; p public.profiles;
begin
  -- Ein normales Mitglied darf nichts freischalten.
  insert into auth.users (id, email) values (v_m, 'vorab-m@test.invalid');
  update public.profiles set status = 'active', role_id = (select id from public.roles where key = 'mitglied') where id = v_m;
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  v_ok := false; begin perform public.pre_registration_save('a@test.invalid', 'A', 'B', v_mit, 'schueler', 7, '7b'); exception when others then v_ok := true; end;
  assert v_ok, '1: Mitglied konnte freischalten';

  -- Owner schaltet frei.
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  v_ok := false; begin perform public.pre_registration_save('o@test.invalid', 'A', 'B', v_own, 'lehrer', null, null); exception when others then v_ok := true; end;
  assert v_ok, '2: Owner-Rolle vergeben';
  v_ok := false; begin perform public.pre_registration_save('vorab-m@test.invalid', 'A', 'B', v_mit, 'lehrer', null, null); exception when others then v_ok := true; end;
  assert v_ok, '3: Freischaltung für bestehendes Konto';
  perform public.pre_registration_save('  Schueler.Test@Test.invalid ', 'Mia', 'Muster', v_mit, 'schueler', 8, '8a');
  perform public.pre_registration_save('lehrer-test@test.invalid', 'Herr', 'Lehrer', v_adm, 'lehrer', 9, '9c');
  v_ok := false; begin perform public.pre_registration_save('schueler.test@test.invalid', 'X', 'Y', v_mit, 'schueler', null, null); exception when others then v_ok := true; end;
  assert v_ok, '4: Doppelte Freischaltung';
  assert public.pre_registration_check('SCHUELER.TEST@test.invalid'), '5: Prüfung erkennt Freischaltung nicht';
  assert not public.pre_registration_check('fremd@test.invalid'), '6: Fremde E-Mail als freigeschaltet erkannt';

  -- Person registriert sich: Name/Rolle kommen aus der Freischaltung, nicht aus dem Formular.
  insert into auth.users (id, email, raw_user_meta_data)
  values (v_s, 'schueler.test@test.invalid', '{"first_name":"Hacker","last_name":"X","class_level":"13"}');
  select * into p from public.profiles where id = v_s;
  assert p.status = 'active' and p.role_id = v_mit and p.first_name = 'Mia' and p.last_name = 'Muster'
     and p.class_level = 8 and p.class_label = '8a' and p.person_type = 'schueler'
     and p.graduation_year is not null, '7: Schüler-Profil falsch';
  assert not public.pre_registration_check('schueler.test@test.invalid'), '8: Freischaltung nach Benutzung noch offen';

  insert into auth.users (id, email) values (v_l, 'lehrer-test@test.invalid');
  select * into p from public.profiles where id = v_l;
  assert p.role_id = v_adm and p.person_type = 'lehrer' and p.class_level is null and p.graduation_year is null,
    '9: Lehrer-Profil falsch (keine Klasse, kein Austrittsjahr)';

  -- Widerrufen: danach keine automatische Freigabe mehr.
  v_id := public.pre_registration_save('widerruf@test.invalid', 'W', 'R', v_mit, 'schueler', null, null);
  perform public.pre_registration_revoke(v_id);
  assert not public.pre_registration_check('widerruf@test.invalid'), '10: Widerruf wirkt nicht';
  insert into auth.users (id, email) values (v_x, 'widerruf@test.invalid');
  assert (select status from public.profiles where id = v_x) = 'pending', '11: Widerrufene Freischaltung trotzdem aktiv';

  raise exception 'ALLE_TESTS_BESTANDEN';
end $$;
