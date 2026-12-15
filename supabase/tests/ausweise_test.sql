-- Datenbanktest Phase 7 (Ausweise). Wird zurückgerollt (ALLE_TESTS_BESTANDEN).
do $$
declare
  v_o uuid; v_a uuid := gen_random_uuid(); v_m uuid := gen_random_uuid();
  v_card jsonb; v_card2 uuid; v_old_print text; v_new_print text; v_t jsonb; v_r jsonb; v_ok boolean;
  v_vis uuid; v_link text; v_vt jsonb; v_n int; v_num text;
begin
  select id into v_o from public.profiles where is_owner;
  if v_o is null then v_o := gen_random_uuid(); insert into auth.users (id, email) values (v_o, 'o@test.invalid'); end if;
  insert into auth.users (id, email) values (v_a, 'ba@test.invalid'), (v_m, 'bm@test.invalid');
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated')::text, true);
  perform public.admin_set_status(v_a, 'active');
  perform public.admin_set_role(v_a, (select id from public.roles where key = 'admin'));
  perform public.admin_set_status(v_m, 'active');
  update public.profiles set phone = '0151 123', phone_visible = false where id = v_m;

  -- 1) Mitglied bekommt automatisch eine Karte mit Kartennummer; geheime Codes nicht lesbar
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_card := public.my_badge();
  assert v_card->>'card_number' ~ '^K-\d{5}$' and v_card->>'status' = 'aktiv', '1: Karte fehlt ' || coalesce(v_card::text, 'null');
  assert (public.my_badge())->>'id' = v_card->>'id', '1: zweite Karte angelegt';
  execute 'set local role authenticated';
  v_ok := false; begin perform print_code from public.badge_cards; exception when others then v_ok := true; end;
  assert v_ok, '1: Mitglied kann Karten-Code lesen';
  assert (select count(*) = 1 from public.badge_cards), '1: RLS zeigt fremde Karten';
  execute 'reset role';
  v_ok := false; begin perform public.badge_codes(array[(v_card->>'id')::uuid], false); exception when others then v_ok := true; end;
  assert v_ok, '1: Mitglied bekam Codes';

  -- 2) Gedruckte Karte (fester Code) und manuelle Nummer prüfen; Kontakt nur wenn freigegeben
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  select print_code into v_old_print from public.badge_codes(array[(v_card->>'id')::uuid], true);
  v_r := public.check_badge('p' || v_old_print);
  assert (v_r->>'valid')::boolean and v_r->>'method' = 'karte' and v_r->>'card_number' = v_card->>'card_number', '2: Karte ungültig ' || v_r::text;
  assert v_r->>'phone' is null and jsonb_array_length(v_r->'permissions') > 0, '2: Kontakt/Rechte falsch';
  v_r := public.check_badge_number(lower(replace(v_card->>'card_number', '-', '')));
  assert (v_r->>'valid')::boolean and v_r->>'method' = 'manuell', '2: Kartennummer nicht erkannt';
  select member_number into v_num from public.profiles where id = v_m;
  v_r := public.check_badge_number(v_num);
  assert (v_r->>'valid')::boolean, '2: Mitgliedsnummer nicht erkannt';
  v_r := public.check_badge_number('K-99999');
  assert not (v_r->>'valid')::boolean, '2: Unbekannte Nummer gültig';
  assert (select printed_at is not null from public.badge_cards where id = (v_card->>'id')::uuid), '2: Druck nicht vermerkt';

  -- 3) Sperren mit Grund → App-Code wird verweigert, Karte ungültig, Mitglied benachrichtigt; Entsperren
  v_ok := false; begin perform public.badge_set_status((v_card->>'id')::uuid, 'gesperrt', ''); exception when others then v_ok := true; end;
  assert v_ok, '3: Sperre ohne Grund';
  perform public.badge_set_status((v_card->>'id')::uuid, 'gesperrt', 'Ausweis verliehen');
  assert exists (select 1 from public.notifications where user_id = v_m and title = 'Dein Ausweis wurde gesperrt'), '3: Mitglied nicht informiert';
  v_r := public.check_badge('p' || v_old_print);
  assert not (v_r->>'valid')::boolean and v_r->>'reason' like 'Ausweis gesperrt: Ausweis verliehen%', '3: gesperrte Karte gültig';
  -- Missbrauch: gesperrte Karte vorgezeigt → Verwalter (Owner + Admin) gewarnt
  assert exists (select 1 from public.notifications where user_id = v_o and title like 'Ausweis-Warnung%'), '3: keine Missbrauchswarnung';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.issue_badge_token(); exception when others then v_ok := true; end;
  assert v_ok, '3: gesperrter Ausweis bekam Code';
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  perform public.badge_set_status((v_card->>'id')::uuid, 'aktiv', null);

  -- 4) Verlust melden → sofort gesperrt, Verwalter informiert; Neu ausstellen macht alte Karte ungültig
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_t := public.issue_badge_token();
  perform public.report_badge_lost();
  assert not exists (select 1 from public.badge_tokens where card_id = (v_card->>'id')::uuid), '4: Codes nach Verlust noch da';
  assert exists (select 1 from public.notifications where user_id = v_a and title like 'Ausweis verloren%'), '4: Admin nicht informiert';
  v_ok := false; begin perform public.issue_badge_token(); exception when others then v_ok := true; end;
  assert v_ok, '4: verlorener Ausweis bekam Code';
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  v_card2 := public.badge_reissue((v_card->>'id')::uuid);
  v_r := public.check_badge('p' || v_old_print);
  assert not (v_r->>'valid')::boolean and v_r->>'reason' like 'Alte Karte%', '4: alte Karte noch gültig';
  select print_code into v_new_print from public.badge_codes(array[v_card2], false);
  assert v_new_print <> v_old_print, '4: gleicher Code';
  assert (public.check_badge('p' || v_new_print)->>'valid')::boolean, '4: neue Karte ungültig';
  assert (select card_number <> v_card->>'card_number' and replaces = (v_card->>'id')::uuid from public.badge_cards where id = v_card2), '4: neue Kartennummer fehlt';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_t := public.issue_badge_token();
  assert (select card_id = v_card2 from public.badge_tokens where token_hash = encode(sha256(convert_to(v_t->>'token', 'UTF8')), 'hex')), '4: Code gehört nicht zur neuen Karte';

  -- 5) Mehrfach ungültige Scans (abgelaufener Code) → Warnung beim dritten
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  update public.badge_tokens set expires_at = now() - interval '1 second' where card_id = v_card2;
  delete from public.notifications where title like 'Ausweis-Warnung%';
  perform public.check_badge(v_t->>'token');
  perform public.check_badge(v_t->>'token');
  assert not exists (select 1 from public.notifications where title like 'Ausweis-Warnung%'), '5: Warnung zu früh';
  perform public.check_badge(v_t->>'token');
  assert exists (select 1 from public.notifications where user_id = v_o and title like 'Ausweis-Warnung%'), '5: keine Warnung nach 3 ungültigen Scans';

  -- 6) Besucherausweis: höchstens 31 Tage; Link-Code ohne Anmeldung; Zeitraum wird geprüft
  v_ok := false; begin perform public.badge_visitor_create(jsonb_build_object('name', 'Gast', 'valid_from', now(), 'valid_until', now() + interval '40 days')); exception when others then v_ok := true; end;
  assert v_ok, '6: 40 Tage erlaubt';
  v_vis := public.badge_visitor_create(jsonb_build_object('name', 'Herr Licht', 'org', 'Bühnenfirma', 'purpose', 'Lichtaufbau',
    'valid_from', now() - interval '1 hour', 'valid_until', now() + interval '1 day'));
  select link_code into v_link from public.badge_codes(array[v_vis], false);
  perform set_config('request.jwt.claims', '', true);
  execute 'set local role anon';
  assert (public.visitor_badge(v_link)->>'usable')::boolean and public.visitor_badge(v_link)->>'name' = 'Herr Licht', '6: Besucher-Link geht nicht';
  assert public.visitor_badge('x') is null, '6: kurzer Link liefert Daten';
  v_vt := public.issue_visitor_token(v_link);
  v_ok := false; begin perform public.check_badge(v_vt->>'token'); exception when others then v_ok := true; end;
  assert v_ok, '6: anonym prüfen möglich';
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  v_r := public.check_badge(v_vt->>'token');
  assert (v_r->>'valid')::boolean and v_r->>'kind' = 'besucher' and v_r->>'method' = 'link' and v_r->>'visitor_org' = 'Bühnenfirma', '6: Besucher ungültig ' || v_r::text;
  update public.badge_cards set valid_until = now() - interval '1 minute', valid_from = now() - interval '2 hours' where id = v_vis;
  v_r := public.check_badge_number((select card_number from public.badge_cards where id = v_vis));
  assert v_r->>'reason' = 'Besucherausweis abgelaufen.', '6: abgelaufener Besucher gültig';
  v_ok := false; begin perform public.issue_visitor_token(v_link); exception when others then v_ok := true; end;
  assert v_ok, '6: abgelaufener Besucher bekam Code';

  -- 7) Design: nur Verwalter, Farben geprüft; Protokoll für Verwalter
  perform public.badge_design_save(jsonb_build_object('title', 'AK Technik GSG', 'colors', jsonb_build_object('mitglied', '#00FF88', 'admin', 'rot')));
  assert (select title = 'AK Technik GSG' and colors->>'mitglied' = '#00ff88' and colors->>'admin' = '#22d3ee' from public.badge_design), '7: Design falsch gespeichert';
  select count(*) into v_n from public.badge_scan_log(true, null, 100);
  assert v_n >= 5, '7: Protokoll unvollständig';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.badge_design_save('{"title":"Hack"}'); exception when others then v_ok := true; end;
  assert v_ok, '7: Mitglied änderte Design';
  assert (select count(*) = 0 from public.badge_scan_log(false, null, 100)), '7: Mitglied sieht Protokoll';
  assert (select count(*) >= 6 from public.audit_log where action like 'badge.%'), '7: Audit fehlt';

  raise exception 'ALLE_TESTS_BESTANDEN';
end;
$$;
