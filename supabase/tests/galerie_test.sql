-- Datenbanktest Fotogalerie. Wird zurückgerollt (ALLE_TESTS_BESTANDEN).
do $$
declare
  v_o uuid; v_a uuid := gen_random_uuid(); v_m uuid := gen_random_uuid(); v_n uuid := gen_random_uuid(); v_p uuid := gen_random_uuid();
  r record; v_id uuid; v_ok boolean; n int; paths text[];
begin
  select id into v_o from public.profiles where is_owner;
  if v_o is null then v_o := gen_random_uuid(); insert into auth.users (id, email) values (v_o, 'o@test.invalid'); end if;
  insert into auth.users (id, email) values (v_a, 'ga@test.invalid'), (v_m, 'gm@test.invalid'), (v_n, 'gn@test.invalid'), (v_p, 'gp@test.invalid');
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.admin_set_status(v_a, 'active');
  perform public.admin_set_role(v_a, (select id from public.roles where key = 'admin'));
  perform public.admin_set_status(v_m, 'active');
  perform public.admin_set_status(v_n, 'active');

  -- 1) Nicht freigeschaltete Person darf nichts hochladen
  perform set_config('request.jwt.claims', json_build_object('sub', v_p, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  v_ok := false; begin perform public.gallery_begin('x', null, 10, 10); exception when others then v_ok := true; end;
  assert v_ok, '1: Wartende Person konnte hochladen';

  -- 2) Mitglied M lädt hoch: Pfade unter eigener Kennung
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  select * into r from public.gallery_begin('  Aufbau Aula  ', null, 2000, 1500);
  v_id := r.id;
  assert r.path = v_m::text || '/' || v_id::text || '.jpg' and r.thumb_path like '%_t.jpg', '2: Pfade falsch';
  assert (select caption from public.gallery_photos where id = v_id) = 'Aufbau Aula', '3: Bildunterschrift nicht bereinigt';
  -- 4) Abschluss ohne hochgeladene Dateien scheitert
  v_ok := false; begin perform public.gallery_finish(v_id); exception when others then v_ok := true; end;
  assert v_ok, '4: Abschluss ohne Dateien';
  insert into storage.objects (bucket_id, name, owner) values ('gallery', r.path, v_m), ('gallery', r.thumb_path, v_m);
  perform public.gallery_finish(v_id);
  assert (select status from public.gallery_photos where id = v_id) = 'intern', '5: nicht intern';

  -- 6) Anderes Mitglied N sieht es (RLS), darf es aber nicht freigeben oder löschen
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', v_n, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  select count(*) into n from public.gallery_photos where id = v_id;
  assert n = 1, '6: Mitglied sieht internes Foto nicht';
  execute 'reset role';
  v_ok := false; begin perform public.gallery_publish(v_id, true, true); exception when others then v_ok := true; end;
  assert v_ok, '7: Mitglied konnte freigeben';
  v_ok := false; begin perform public.gallery_delete(v_id, true); exception when others then v_ok := true; end;
  assert v_ok, '8: Mitglied konnte fremdes Foto löschen';

  -- 9) Anonym: internes Foto nicht in der öffentlichen Galerie
  assert not exists (select 1 from public.public_gallery(30, null) where id = v_id), '9: internes Foto öffentlich';

  -- 10) Admin: ohne Einwilligung keine Freigabe, mit Einwilligung öffentlich + Protokoll
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  v_ok := false; begin perform public.gallery_publish(v_id, true, false); exception when others then v_ok := true; end;
  assert v_ok, '10: Freigabe ohne Einwilligung';
  perform public.gallery_publish(v_id, true, true);
  assert exists (select 1 from public.public_gallery(30, null) where id = v_id), '11: nicht öffentlich';
  assert exists (select 1 from public.audit_log where action = 'gallery.publish' and entity_id = v_id::text), '12: kein Protokoll';
  -- 13) Zurück auf intern
  perform public.gallery_publish(v_id, false, false);
  assert not exists (select 1 from public.public_gallery(30, null) where id = v_id), '13: noch öffentlich';

  -- 14) Eigentümer löscht: Pfade kommen zurück, Zeile weg
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  paths := public.gallery_delete(v_id, false);
  assert array_length(paths, 1) = 2 and not exists (select 1 from public.gallery_photos where id = v_id), '14: Löschen fehlgeschlagen';

  -- 15) Unfertige Fotos sieht nur die hochladende Person
  select * into r from public.gallery_begin('halb', null, 10, 10);
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', v_n, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  select count(*) into n from public.gallery_photos where id = r.id;
  assert n = 0, '15: unfertiges Foto für andere sichtbar';
  execute 'reset role';
  raise exception 'ALLE_TESTS_BESTANDEN';
end;
$$;

-- Speicherregeln für Besucher und zweistufiges Löschen.
do $$
declare
  v_o uuid; v_a uuid := gen_random_uuid(); v_m uuid := gen_random_uuid(); v_n uuid := gen_random_uuid();
  r record; v_id uuid; v_ok boolean; paths text[];
begin
  select id into v_o from public.profiles where is_owner;
  insert into auth.users (id, email) values (v_a, 'ga@test.invalid'), (v_m, 'gm@test.invalid'), (v_n, 'gn@test.invalid');
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.admin_set_status(v_a, 'active');
  perform public.admin_set_role(v_a, (select id from public.roles where key = 'admin'));
  perform public.admin_set_status(v_m, 'active');
  perform public.admin_set_status(v_n, 'active');
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  select * into r from public.gallery_begin('x', null, 10, 10);
  v_id := r.id;
  insert into storage.objects (bucket_id, name, owner) values ('gallery', r.path, v_m), ('gallery', r.thumb_path, v_m);
  perform public.gallery_finish(v_id);
  perform set_config('request.jwt.claims', json_build_object('sub', v_n, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  v_ok := false; begin perform public.gallery_delete(v_id, true); exception when others then v_ok := true; end;
  assert v_ok, '1: fremder Probelauf erlaubt';
  execute 'set local role anon';
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  assert not public.gallery_object_visible(r.path), '2: Besucher sieht interne Datei';
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  perform public.gallery_publish(v_id, true, true);
  execute 'set local role anon';
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  assert public.gallery_object_visible(r.thumb_path), '3: Besucher sieht öffentliche Datei nicht';
  assert (select count(*) from storage.objects where bucket_id = 'gallery' and name = r.path) = 1, '4: Speicherregel für Besucher greift nicht';
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  paths := public.gallery_delete(v_id, true);
  assert exists (select 1 from public.gallery_photos where id = v_id), '5: Probelauf hat gelöscht';
  paths := public.gallery_delete(v_id, false);
  assert array_length(paths, 1) = 2 and not exists (select 1 from public.gallery_photos where id = v_id), '6: Löschen fehlgeschlagen';
  raise exception 'ALLE_TESTS_BESTANDEN';
end;
$$;
