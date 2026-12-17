-- Datenbanktest: Lehrer/in nur per Freischaltung. Wird zurückgerollt (ALLE_TESTS_BESTANDEN).
do $$
declare v_o uuid; v_m uuid := gen_random_uuid(); v_m2 uuid := gen_random_uuid(); v_ok boolean; p public.profiles;
begin
  select id into v_o from public.profiles where is_owner;
  insert into auth.users (id, email) values (v_m, 'lf1@test.invalid'), (v_m2, 'lf2@test.invalid');
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.admin_set_status(v_m, 'active');
  perform public.admin_set_status(v_m2, 'active');
  update public.profiles set person_type = null, class_level = null, graduation_year = null where id in (v_m, v_m2);

  -- 1) Mitglied kann sich nicht selbst als Lehrer/in eintragen
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  v_ok := false; begin perform public.set_my_class('lehrer', null, ''); exception when others then v_ok := true; end;
  assert v_ok, '1: Selbst als Lehrer eingetragen';
  assert (select person_type from public.profiles where id = v_m) is null, '1b: Art gesetzt';
  -- 2) Schüler/in geht weiterhin
  perform public.set_my_class('schueler', 7, '7a');
  assert (select person_type from public.profiles where id = v_m) = 'schueler', '2: Schüler nicht gespeichert';
  -- 3) Mitglied darf andere nicht umstellen
  v_ok := false; begin perform public.admin_set_person_type(v_m2, 'lehrer'); exception when others then v_ok := true; end;
  assert v_ok, '3: Mitglied hat Art umgestellt';
  -- 4) AK-Leitung stellt auf Lehrer/in um: Klasse und Austritt weg, protokolliert
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.admin_set_person_type(v_m, 'lehrer');
  select * into p from public.profiles where id = v_m;
  assert p.person_type = 'lehrer' and p.class_level is null and p.graduation_year is null, '4: Umstellung fehlerhaft';
  assert exists (select 1 from public.audit_log where action = 'user.person_type' and entity_id = v_m::text), '4b: kein Protokoll';
  -- 5) Ungültige Art
  v_ok := false; begin perform public.admin_set_person_type(v_m, 'xyz'); exception when others then v_ok := true; end;
  assert v_ok, '5: ungültige Art angenommen';
  raise exception 'ALLE_TESTS_BESTANDEN';
end;
$$;
