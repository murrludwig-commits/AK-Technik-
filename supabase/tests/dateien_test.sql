-- Datenbanktest Phase 6 (Dateien). Wird zurückgerollt (ALLE_TESTS_BESTANDEN).
-- Der Speicher wird mit Einträgen in storage.objects nachgestellt (echte Größe in metadata.size).
do $$
declare
  v_o uuid; v_a uuid := gen_random_uuid(); v_m uuid := gen_random_uuid(); v_m2 uuid := gen_random_uuid(); v_b uuid := gen_random_uuid();
  r jsonb; v_f uuid; v_g uuid; v_ord uuid; v_dir uuid; v_ok boolean; v_n int; v_paths text[]; v_share uuid;
begin
  select id into v_o from public.profiles where is_owner;
  if v_o is null then v_o := gen_random_uuid(); insert into auth.users (id, email) values (v_o, 'o@test.invalid'); end if;
  insert into auth.users (id, email) values (v_a, 'fa@test.invalid'), (v_m, 'fm@test.invalid'), (v_m2, 'fm2@test.invalid'), (v_b, 'fb@test.invalid');
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated')::text, true);
  perform public.admin_set_status(v_a, 'active');
  perform public.admin_set_role(v_a, (select id from public.roles where key = 'admin'));
  perform public.admin_set_status(v_m, 'active');
  perform public.admin_set_status(v_m2, 'active');
  perform public.admin_set_status(v_b, 'active');
  perform public.admin_set_role(v_b, (select id from public.roles where key = 'besucher'));

  -- 1) Private Datei hochladen: echte Größe zählt; andere sehen sie nicht
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  r := public.file_begin_upload(null, '{"name":"Plan.pdf","mime":"application/pdf","size":1000}');
  v_f := (r ->> 'file_id')::uuid;
  assert not (public.file_finish_upload((r ->> 'version_id')::uuid) ->> 'ok')::boolean, '1: ohne Objekt fertig gemeldet';
  r := public.file_begin_upload(v_f, '{"name":"Plan.pdf","mime":"application/pdf","size":1000}');
  insert into storage.objects (bucket_id, name, metadata) values ('files', r ->> 'path', '{"size": 2048}');
  assert (public.file_finish_upload((r ->> 'version_id')::uuid) ->> 'ok')::boolean, '1: Upload nicht fertig';
  assert (select size_bytes = 2048 and current_version_id is not null from public.files where id = v_f), '1: echte Größe nicht übernommen';
  assert public.file_usage_bytes(v_m) = 2048, '1: Verbrauch falsch';
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  assert not public.can_read_file(v_f), '1: Admin liest private Datei';

  -- 2) Grenzen: 10 MB pro Datei, persönliche Grenze (Owner setzt 1 MB)
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.file_begin_upload(null, '{"name":"gross.mp4","size":11000000}'); exception when others then v_ok := true; end;
  assert v_ok, '2: 11 MB erlaubt';
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated')::text, true);
  perform public.set_file_quota(v_m, 1, false);
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.file_begin_upload(null, '{"name":"zwei.pdf","size":2000000}'); exception when others then v_ok := true; end;
  assert v_ok, '2: Speichergrenze nicht geprüft';
  -- Angabe klein, echte Datei groß → beim Abschluss abgelehnt
  r := public.file_begin_upload(null, '{"name":"trick.pdf","size":10}');
  insert into storage.objects (bucket_id, name, metadata) values ('files', r ->> 'path', '{"size": 3000000}');
  assert not (public.file_finish_upload((r ->> 'version_id')::uuid) ->> 'ok')::boolean, '2: Größen-Trick nicht erkannt';
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.set_file_quota(v_m, 500, false); exception when others then v_ok := true; end;
  assert v_ok, '2: Admin änderte Grenze (nur Owner)';
  assert public.file_limit_mb(v_a) is null, '2: Admin nicht unbegrenzt';

  -- 3) Freigabe an Person, mit Ablauf; nur Besitzer gibt private Dateien frei
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_share := public.file_share(v_f, null, v_m2, null, false, null);
  perform set_config('request.jwt.claims', json_build_object('sub', v_m2, 'role', 'authenticated')::text, true);
  assert public.can_read_file(v_f) and not public.can_edit_file(v_f), '3: Lesefreigabe falsch';
  assert exists (select 1 from public.notifications where user_id = v_m2 and title like 'Mit dir geteilt%'), '3: nicht benachrichtigt';
  v_ok := false; begin perform public.file_share(v_f, null, v_a, null, true, null); exception when others then v_ok := true; end;
  assert v_ok, '3: Fremder gab private Datei frei';
  update public.file_shares set expires_at = now() - interval '1 minute' where id = v_share;
  assert not public.can_read_file(v_f), '3: abgelaufene Freigabe gilt noch';

  -- 4) Gemeinsamer Ordner: alle mit files.use lesen; fremde Datei nur Ersteller oder files.manage ändern; Besucher nichts
  v_dir := public.folder_save(null, null, 'Anleitungen', 'gemeinsam', null);
  r := public.file_begin_upload(null, jsonb_build_object('name', 'X32.pdf', 'size', 100, 'folder_id', v_dir));
  v_g := (r ->> 'file_id')::uuid;
  insert into storage.objects (bucket_id, name, metadata) values ('files', r ->> 'path', '{"size": 100}');
  perform public.file_finish_upload((r ->> 'version_id')::uuid);
  assert (select scope = 'gemeinsam' and folder_id = v_dir from public.files where id = v_g), '4: Bereich falsch';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  assert public.can_read_file(v_g) and not public.can_edit_file(v_g), '4: Mitglied darf fremde gemeinsame Datei ändern';
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  assert public.can_edit_file(v_g), '4: files.manage darf nicht ändern';
  perform set_config('request.jwt.claims', json_build_object('sub', v_b, 'role', 'authenticated')::text, true);
  assert not public.can_read_file(v_g), '4: Besucher liest gemeinsame Datei';

  -- 5) Anhang an Auftrag: Team-Mitglied darf anhängen, Rechte wie der Auftrag
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  v_ord := public.save_order(null, jsonb_build_object('title', 'Dateitest', 'starts_at', now() + interval '5 days', 'ends_at', now() + interval '5 days 1 hour'));
  perform public.set_order_member(v_ord, v_m2, null, false);
  perform set_config('request.jwt.claims', json_build_object('sub', v_m2, 'role', 'authenticated')::text, true);
  r := public.file_begin_upload(null, jsonb_build_object('name', 'Buehnenplan.png', 'size', 50, 'order_id', v_ord));
  assert (select scope = 'anhang' from public.files where id = (r ->> 'file_id')::uuid), '5: kein Anhang';
  perform set_config('request.jwt.claims', json_build_object('sub', v_b, 'role', 'authenticated')::text, true);
  assert not public.can_read_file((r ->> 'file_id')::uuid), '5: Besucher liest Anhang';
  v_ok := false; begin perform public.file_begin_upload(null, jsonb_build_object('name', 'x.png', 'size', 50, 'order_id', v_ord)); exception when others then v_ok := true; end;
  assert v_ok, '5: Besucher hängt an';

  -- 6) Papierkorb: endgültig löschen nur aus dem Papierkorb; liefert Speicherpfade
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.file_purge(v_f); exception when others then v_ok := true; end;
  assert v_ok, '6: ohne Papierkorb gelöscht';
  perform public.file_trash(v_f, false);
  perform public.file_trash(v_f, true);
  assert (select deleted_at is null from public.files where id = v_f), '6: Wiederherstellen falsch';
  perform public.file_trash(v_f, false);
  v_paths := public.file_purge(v_f);
  assert array_length(v_paths, 1) >= 1 and not exists (select 1 from public.files where id = v_f), '6: Löschen falsch';

  -- 7) Ordnerfreigabe gilt für enthaltene Dateien; Umbenennen; Schlagwörter
  v_dir := public.folder_save(null, null, 'Privat', 'privat', null);
  r := public.file_begin_upload(null, jsonb_build_object('name', 'notiz.txt', 'size', 5, 'folder_id', v_dir));
  v_f := (r ->> 'file_id')::uuid;
  perform public.file_share(null, v_dir, v_m2, null, true, now() + interval '1 day');
  perform set_config('request.jwt.claims', json_build_object('sub', v_m2, 'role', 'authenticated')::text, true);
  assert public.can_read_file(v_f) and public.can_edit_file(v_f), '7: Ordnerfreigabe gilt nicht';
  perform public.file_update(v_f, 'Notiz neu.txt', 'Beschreibung', array['Licht', ' licht ', 'Ton']);
  assert (select name = 'Notiz neu.txt' and tags @> array['licht', 'ton'] and cardinality(tags) = 2 from public.files where id = v_f), '7: Ändern falsch';
  v_ok := false; begin perform public.file_update(v_f, 'a/b.txt', '', '{}'); exception when others then v_ok := true; end;
  assert v_ok, '7: Schrägstrich im Namen erlaubt';

  -- 8) RLS: direkte Abfrage zeigt fremde private Dateien nicht; direktes Schreiben verboten
  perform set_config('request.jwt.claims', json_build_object('sub', v_b, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into v_n from public.files;
  assert v_n = 0, '8: Besucher sieht Dateien';
  v_ok := false; begin insert into public.files (scope, name) values ('gemeinsam', 'x'); exception when others then v_ok := true; end;
  assert v_ok, '8: direktes Schreiben erlaubt';
  execute 'reset role';
  raise exception 'ALLE_TESTS_BESTANDEN';
end;
$$;
