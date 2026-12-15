-- Datenbanktest für Phase 2 (Inventar). Läuft in einem DO-Block und wird am Ende
-- vollständig zurückgerollt (Meldung ALLE_TESTS_BESTANDEN). Erwartet eine leere Datenbank.
do $$
declare
  v_owner uuid := gen_random_uuid();
  v_staff uuid := gen_random_uuid();
  v_member uuid := gen_random_uuid();
  v_lager uuid; v_regal uuid; v_fach uuid;
  v_cat uuid; v_mic uuid; v_cable uuid; v_loan uuid; v_res uuid;
  v_ok boolean; v_n int; v_path text; v_ov jsonb;
begin
  assert not exists (select 1 from public.profiles), 'Test erwartet eine leere Datenbank';

  insert into auth.users (id, email) values (v_owner, 'o@test.invalid');
  insert into auth.users (id, email) values (v_staff, 's@test.invalid');
  insert into auth.users (id, email) values (v_member, 'm@test.invalid');
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  perform public.admin_set_status(v_staff, 'active');
  perform public.admin_set_role(v_staff, (select id from public.roles where key = 'mitarbeiter'));
  perform public.admin_set_status(v_member, 'active');   -- Rolle Mitglied: nur inventory.view

  -- 1) Lagerorte als Baum, Pfad, keine Zyklen
  v_lager := public.save_location(null, null, 'Technikraum', 'lager', '');
  v_regal := public.save_location(null, v_lager, 'Regal A', 'regal', '');
  v_fach := public.save_location(null, v_regal, 'Fach 2', 'fach', '');
  assert public.location_path(v_fach) = 'Technikraum › Regal A › Fach 2', '1: Pfad falsch: ' || coalesce(public.location_path(v_fach), 'null');
  v_ok := false; begin perform public.save_location(v_lager, v_fach, 'Technikraum', 'lager', ''); exception when others then v_ok := true; end;
  assert v_ok, '1: Zyklus nicht verhindert';

  -- 2) Mitglied darf nicht bearbeiten
  perform set_config('request.jwt.claims', json_build_object('sub', v_member, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.save_item(null, '{"name":"X"}'); exception when others then v_ok := true; end;
  assert v_ok, '2: Mitglied konnte Gerät anlegen';

  -- 3) Mitarbeiter legt Geräte an
  perform set_config('request.jwt.claims', json_build_object('sub', v_staff, 'role', 'authenticated')::text, true);
  select id into v_cat from public.item_categories where name = 'Mikrofone';
  v_mic := public.save_item(null, jsonb_build_object('name', 'Funkmikrofon', 'category_id', v_cat, 'location_id', v_fach,
                                                     'current_value', '150.00', 'condition', 'gut'));
  v_cable := public.save_item(null, jsonb_build_object('name', 'XLR-Kabel 10 m', 'quantity', '12', 'min_stock', '15', 'current_value', '10'));
  assert (select inventory_number ~ '^INV-\d{5}$' and tag_code ~ '^[0-9a-f]{18}$' from public.items where id = v_mic), '3: Kennungen falsch';
  assert public.resolve_tag((select tag_code from public.items where id = v_mic)) = v_mic, '3: QR-Kennung nicht auflösbar';
  assert public.resolve_tag(lower((select inventory_number from public.items where id = v_mic))) = v_mic, '3: Inventarnummer nicht auflösbar';

  -- 4) Ausleihe: Menge, Zustand, Rückgabe
  v_loan := public.loan_item(v_cable, v_member, null, 10, current_date + 7, 'Konzert');
  assert public.item_available(v_cable) = 2, '4: Verfügbarkeit falsch';
  v_ok := false; begin perform public.loan_item(v_cable, null, 'Extern', 3, null, null); exception when others then v_ok := true; end;
  assert v_ok, '4: Mehr ausgeliehen als verfügbar';
  perform public.return_loan(v_loan, null, 'vollständig');
  assert public.item_available(v_cable) = 12, '4: Rückgabe nicht verbucht';
  perform public.set_item_condition(v_mic, 'defekt', 'Kapsel kaputt');
  v_ok := false; begin perform public.loan_item(v_mic, v_member, null, 1, null, null); exception when others then v_ok := true; end;
  assert v_ok, '4: Defektes Gerät ausgeliehen';
  perform public.set_item_condition(v_mic, 'gut', 'repariert');

  -- 5) Reservierungen: Konflikt bei Einzelgerät, Menge bei Mengenartikel
  v_res := public.reserve_item(v_mic, '2027-01-10 14:00+01', '2027-01-10 22:00+01', 'Konzert', 1, null);
  v_ok := false; begin perform public.reserve_item(v_mic, '2027-01-10 20:00+01', '2027-01-11 01:00+01', 'Party', 1, null); exception when others then v_ok := true; end;
  assert v_ok, '5: Überlappende Reservierung erlaubt';
  perform public.reserve_item(v_mic, '2027-01-10 22:00+01', '2027-01-10 23:00+01', 'Direkt danach', 1, null);
  perform public.cancel_reservation(v_res);
  perform public.reserve_item(v_mic, '2027-01-10 20:00+01', '2027-01-10 21:00+01', 'Nach Storno frei', 1, null);
  perform public.reserve_item(v_cable, '2027-02-01 10:00+01', '2027-02-01 12:00+01', 'A', 8, null);
  v_ok := false; begin perform public.reserve_item(v_cable, '2027-02-01 11:00+01', '2027-02-01 13:00+01', 'B', 5, null); exception when others then v_ok := true; end;
  assert v_ok, '5: Mengenkonflikt nicht erkannt';
  perform public.reserve_item(v_cable, '2027-02-01 11:00+01', '2027-02-01 13:00+01', 'C', 4, null);

  -- 6) Verschieben, Übersicht, Mindestbestand
  perform public.move_item(v_mic, v_lager);
  v_ov := public.inventory_overview();
  assert (v_ov->>'geraete')::int = 2 and (v_ov->>'stueck')::int = 13, '6: Anzahl falsch: ' || v_ov::text;
  assert (v_ov->>'wert')::numeric = 270, '6: Wert falsch: ' || v_ov::text;
  assert (v_ov->>'unter_mindestbestand')::int = 1, '6: Mindestbestand nicht erkannt';

  -- 7) Archivieren nur ohne offene Ausleihe; Lagerort mit Geräten nicht löschbar
  v_loan := public.loan_item(v_mic, v_member, null, 1, null, null);
  v_ok := false; begin perform public.archive_item(v_mic, true); exception when others then v_ok := true; end;
  assert v_ok, '7: Ausgeliehenes Gerät archiviert';
  perform public.return_loan(v_loan, 'gebraucht', null);
  assert (select condition from public.items where id = v_mic) = 'gebraucht', '7: Rückgabezustand nicht übernommen';
  perform public.archive_item(v_mic, true);
  v_ok := false; begin perform public.delete_location(v_lager); exception when others then v_ok := true; end;
  assert v_ok, '7: Lagerort mit Geräten/Unterorten gelöscht';

  -- 8) Verlauf geschrieben
  select count(*) into v_n from public.item_history where item_id = v_mic;
  assert v_n >= 9, '8: Verlauf unvollständig (' || v_n || ')';

  -- 9) RLS: Mitglied liest, Rolle ohne inventory.view nicht
  perform set_config('request.jwt.claims', json_build_object('sub', v_member, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into v_n from public.items;
  assert v_n = 2, '9: Mitglied sieht Inventar nicht (' || v_n || ')';
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  perform public.set_user_override(v_member, 'inventory.view', false, null);
  perform set_config('request.jwt.claims', json_build_object('sub', v_member, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into v_n from public.items;
  assert v_n = 0, '9: Entzogenes Recht wirkt nicht auf RLS';
  execute 'reset role';

  raise exception 'ALLE_TESTS_BESTANDEN';
end;
$$;

-- Zusatztest: Bestandsauskunft nur mit Inventarrecht; Mengenprüfung auch für Bearbeiter ohne Leserecht.
do $$
declare v_o uuid := gen_random_uuid(); v_e uuid := gen_random_uuid(); v_x uuid := gen_random_uuid(); v_i uuid; v_ok boolean;
begin
  insert into auth.users (id, email) values (v_o, 'o@test.invalid'), (v_e, 'e@test.invalid'), (v_x, 'x@test.invalid');
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated')::text, true);
  perform public.admin_set_status(v_e, 'active');
  perform public.admin_set_status(v_x, 'active');
  perform public.admin_set_role(v_x, (select id from public.roles where key='besucher'));
  perform public.set_user_override(v_e, 'inventory.edit', true, null);
  perform public.set_user_override(v_e, 'inventory.view', false, null);
  v_i := public.save_item(null, '{"name":"Kabel","quantity":"2"}');
  perform set_config('request.jwt.claims', json_build_object('sub', v_e, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.loan_item(v_i, null, 'Extern', 3, null, null); exception when others then v_ok := true; end;
  assert v_ok, 'Überausleihe möglich';
  perform set_config('request.jwt.claims', json_build_object('sub', v_x, 'role', 'authenticated')::text, true);
  assert public.item_available(v_i) is null, 'Besucher erhält Bestandsauskunft';
  raise exception 'ALLE_TESTS_BESTANDEN';
end $$;
