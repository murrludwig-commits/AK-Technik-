-- Datenbanktest Klasse ändern und Hochstufen. Wird zurückgerollt (ALLE_TESTS_BESTANDEN).
do $$
declare v_o uuid; v_a uuid := gen_random_uuid(); v_s uuid := gen_random_uuid(); v_l uuid := gen_random_uuid(); v_9 uuid := gen_random_uuid();
  v_ok boolean; p public.profiles; n int;
begin
  select id into v_o from public.profiles where is_owner;
  insert into auth.users (id, email) values (v_a, 'ka1@test.invalid'), (v_s, 'ks1@test.invalid'), (v_l, 'kl1@test.invalid'), (v_9, 'k91@test.invalid');
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.admin_set_status(v_a, 'active');
  perform public.admin_set_role(v_a, (select id from public.roles where key = 'admin'));
  perform public.admin_set_status(v_s, 'active');
  perform public.admin_set_status(v_l, 'active');
  perform public.admin_set_status(v_9, 'active');
  update public.profiles set person_type = 'schueler', class_level = 7, class_label = '7b', graduation_year = public.default_graduation_year(7), first_name = 'Sina' where id = v_s;
  update public.profiles set person_type = 'lehrer', class_level = null, graduation_year = null where id = v_l;
  update public.profiles set person_type = 'schueler', class_level = 9, class_label = '9a', graduation_year = public.default_graduation_year(9) where id = v_9;

  -- 1) Schüler/in: höher geht, Austrittsjahr neu berechnet, Admin bekommt Meldung
  perform set_config('request.jwt.claims', json_build_object('sub', v_s, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  perform public.change_my_class('schueler', 8, '8c');
  select * into p from public.profiles where id = v_s;
  assert p.class_level = 8 and p.class_label = '8c' and p.graduation_year = public.default_graduation_year(8), '1: Wechsel fehlgeschlagen';
  assert exists (select 1 from public.notifications where user_id = v_a and kind = 'klasse'), '2: keine Meldung an Admin';
  assert exists (select 1 from public.audit_log where action = 'profile.class_change' and entity_id = v_s::text), '3: kein Protokoll';
  -- 4) Gleiche Stufe, nur andere Klasse: Austrittsjahr bleibt
  perform public.change_my_class('schueler', 8, '8a');
  assert (select class_label from public.profiles where id = v_s) = '8a', '4: Klassenbuchstabe nicht geändert';
  -- 5) Niedriger geht nicht
  v_ok := false; begin perform public.change_my_class('schueler', 6, '6a'); exception when others then v_ok := true; end;
  assert v_ok, '5: Klasse herabgesetzt';
  -- 6) Schüler → Lehrer nur über AK-Leitung
  v_ok := false; begin perform public.change_my_class('lehrer', null, null); exception when others then v_ok := true; end;
  assert v_ok, '6: Schüler wurde Lehrer';
  -- 7) Lehrer/in → Schüler/in geht
  perform set_config('request.jwt.claims', json_build_object('sub', v_l, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  perform public.change_my_class('schueler', 5, '5d');
  assert (select person_type = 'schueler' and graduation_year is not null from public.profiles where id = v_l), '7: Lehrer → Schüler fehlgeschlagen';

  -- 8) Hochstufen: 8a → 9a, 5d → 6d, 9a bleibt 9a, Austrittsjahr unverändert
  perform set_config('request.jwt.claims', '{}', true);
  n := public.promote_classes();
  assert (select class_level = 9 and class_label = '9a' from public.profiles where id = v_s), '8: 8a nicht zu 9a';
  assert (select class_level = 6 and class_label = '6d' from public.profiles where id = v_l), '9: 5d nicht zu 6d';
  assert (select class_level = 9 and class_label = '9a' from public.profiles where id = v_9), '10: Klasse 9 hochgestuft';
  assert (select graduation_year = public.default_graduation_year(8) from public.profiles where id = v_s), '11: Austrittsjahr geändert';
  assert public.promote_class_label('Kl. 7', 7, 8) = 'Kl. 7' and public.promote_class_label('10b', 1, 2) = '10b', '12: fremde Bezeichnung verändert';
  raise exception 'ALLE_TESTS_BESTANDEN';
end;
$$;
