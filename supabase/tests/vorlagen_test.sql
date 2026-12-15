-- Datenbanktest Phase 6 Teil 2 (Vorlagen). Wird zurückgerollt (ALLE_TESTS_BESTANDEN).
do $$
declare
  v_o uuid; v_a uuid := gen_random_uuid(); v_w uuid := gen_random_uuid(); v_m uuid := gen_random_uuid(); v_b uuid := gen_random_uuid();
  v_auftrag uuid; v_check uuid; v_t uuid; v_p uuid; v_c uuid; v_ord uuid; v_ord2 uuid; v_item uuid; r jsonb; v_ok boolean; v_n int; v_day text;
begin
  select id into v_o from public.profiles where is_owner;
  if v_o is null then v_o := gen_random_uuid(); insert into auth.users (id, email) values (v_o, 'o@test.invalid'); end if;
  insert into auth.users (id, email) values (v_a, 'va@test.invalid'), (v_w, 'vw@test.invalid'), (v_m, 'vm@test.invalid'), (v_b, 'vb@test.invalid');
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated')::text, true);
  perform public.admin_set_status(v_a, 'active');
  perform public.admin_set_role(v_a, (select id from public.roles where key = 'admin'));
  perform public.admin_set_status(v_w, 'active');
  perform public.admin_set_role(v_w, (select id from public.roles where key = 'mitarbeiter'));
  perform public.admin_set_status(v_m, 'active');
  perform public.admin_set_status(v_b, 'active');
  perform public.admin_set_role(v_b, (select id from public.roles where key = 'besucher'));
  select id into v_auftrag from public.template_types where kind = 'auftrag' order by sort limit 1;
  select id into v_check from public.template_types where kind = 'checkliste' order by sort limit 1;
  insert into public.items (inventory_number, name, quantity) values ('VT-1', 'Testmikrofon', 2) returning id into v_item;
  v_day := to_char((now() at time zone 'Europe/Berlin') + interval '30 days', 'YYYY-MM-DD');

  -- 1) Mitarbeiter legt gemeinsame Vorlage an → wartet auf Freigabe, Admin wird benachrichtigt,
  --    Mitglied sieht sie noch nicht; Inhalt wird bereinigt
  perform set_config('request.jwt.claims', json_build_object('sub', v_w, 'role', 'authenticated')::text, true);
  v_t := public.template_save(null, jsonb_build_object('type_id', v_auftrag, 'title', 'Schulkonzert', 'scope', 'gemeinsam',
    'content', jsonb_build_object('start_time', '18:00', 'duration_min', 150, 'setup_min', 90, 'location', 'Aula',
      'checklist', jsonb_build_array('Mikrofone testen', '  ', 'Bühne kehren'), 'items', jsonb_build_array(jsonb_build_object('item_id', v_item, 'qty', 2)),
      'boese', 'x', 'priority', 'unsinn')));
  assert (select status = 'wartet' and version = 1 from public.templates where id = v_t), '1: Status nicht „wartet“';
  assert (select content->'checklist' = '["Mikrofone testen","Bühne kehren"]'::jsonb and content->>'priority' = 'mittel'
            and not content ? 'boese' from public.templates where id = v_t), '1: Inhalt nicht bereinigt';
  assert exists (select 1 from public.notifications where user_id = v_a and kind = 'vorlage' and link = '/vorlagen/' || v_t), '1: Admin nicht benachrichtigt';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  assert not exists (select 1 from public.templates t where t.id = v_t and public.can_see_template(t)), '1: Mitglied sieht nicht freigegebene Vorlage';
  v_ok := false; begin perform public.order_from_template(v_t, jsonb_build_object('date', v_day)); exception when others then v_ok := true; end;
  assert v_ok, '1: Auftrag aus nicht freigegebener Vorlage';

  -- 2) Mitglied darf keine gemeinsame Vorlage anlegen, aber private; Besucher gar nichts
  v_ok := false; begin perform public.template_save(null, jsonb_build_object('type_id', v_check, 'title', 'X', 'scope', 'gemeinsam')); exception when others then v_ok := true; end;
  assert v_ok, '2: Mitglied legte gemeinsame Vorlage an';
  v_p := public.template_save(null, jsonb_build_object('type_id', v_check, 'title', 'Meine Liste', 'scope', 'privat',
    'content', jsonb_build_object('checklist', jsonb_build_array('Kabel aufrollen'))));
  assert (select status = 'freigegeben' from public.templates where id = v_p), '2: private Vorlage nicht sofort nutzbar';
  perform set_config('request.jwt.claims', json_build_object('sub', v_b, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.template_save(null, jsonb_build_object('type_id', v_check, 'title', 'Bes', 'scope', 'privat')); exception when others then v_ok := true; end;
  assert v_ok, '2: Besucher legte Vorlage an';
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  assert not exists (select 1 from public.templates t where t.id = v_p and public.can_see_template(t)), '2: Admin sieht private Vorlage';

  -- 3) Mitglied kann nicht freigeben; Admin gibt frei → Mitarbeiter benachrichtigt, Mitglied sieht sie
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.template_review(v_t, true, null); exception when others then v_ok := true; end;
  assert v_ok, '3: Mitglied gab frei';
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  perform public.template_review(v_t, true, 'Passt');
  assert exists (select 1 from public.notifications where user_id = v_w and title like 'Vorlage freigegeben%'), '3: Ersteller nicht benachrichtigt';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  assert exists (select 1 from public.templates t where t.id = v_t and public.can_see_template(t)), '3: Mitglied sieht freigegebene Vorlage nicht';
  v_ok := false; begin perform public.template_save(v_t, jsonb_build_object('title', 'Hack')); exception when others then v_ok := true; end;
  assert v_ok, '3: Mitglied änderte gemeinsame Vorlage';

  -- 4) Mitglied ohne orders.create darf keinen Auftrag aus Vorlage erzeugen
  v_ok := false; begin perform public.order_from_template(v_t, jsonb_build_object('date', v_day)); exception when others then v_ok := true; end;
  assert v_ok, '4: Mitglied erzeugte Auftrag';

  -- 5) Mitarbeiter: Auftrag aus Vorlage – Zeiten (Berliner Zeit), Aufbau, Checkliste, Reservierung
  perform set_config('request.jwt.claims', json_build_object('sub', v_w, 'role', 'authenticated')::text, true);
  r := public.order_from_template(v_t, jsonb_build_object('date', v_day, 'title', 'Winterkonzert'));
  v_ord := (r->>'order_id')::uuid;
  assert jsonb_array_length(r->'notes') = 0, '5: unerwartete Hinweise ' || (r->'notes')::text;
  assert (select title = 'Winterkonzert' and location = 'Aula'
            and to_char(starts_at at time zone 'Europe/Berlin', 'YYYY-MM-DD HH24:MI') = v_day || ' 18:00'
            and ends_at - starts_at = interval '150 minutes' and starts_at - setup_from = interval '90 minutes'
          from public.orders where id = v_ord), '5: Auftragsdaten falsch';
  assert (select count(*) = 2 from public.order_checklist where order_id = v_ord), '5: Checkliste fehlt';
  assert (select quantity = 2 from public.reservations where order_id = v_ord and item_id = v_item and cancelled_at is null), '5: Gerät nicht reserviert';
  -- Zweiter Auftrag zur selben Zeit: Gerät belegt → Hinweis, Auftrag entsteht trotzdem
  r := public.order_from_template(v_t, jsonb_build_object('date', v_day));
  v_ord2 := (r->>'order_id')::uuid;
  assert v_ord2 is not null and jsonb_array_length(r->'notes') = 1 and (r->>'notes') like '%Testmikrofon%', '5: Konflikt nicht gemeldet';

  -- 6) Vergangenheit und fehlende Zeit abgelehnt
  v_ok := false; begin perform public.order_from_template(v_t, jsonb_build_object('date', '2020-01-01')); exception when others then v_ok := true; end;
  assert v_ok, '6: Vergangenheit erlaubt';

  -- 7) Bearbeiten durch Mitarbeiter → neue Version, wieder zur Freigabe; Versionen sichtbar; wiederherstellen
  perform public.template_save(v_t, jsonb_build_object('title', 'Schulkonzert groß', 'content', jsonb_build_object('start_time', '19:00')));
  assert (select version = 2 and status = 'wartet' from public.templates where id = v_t), '7: Version/Status falsch';
  assert (select count(*) = 2 from public.template_versions where template_id = v_t), '7: Versionen fehlen';
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  perform public.template_restore_version(v_t, 1);
  assert (select version = 3 and status = 'freigegeben' and title = 'Schulkonzert' and content->>'start_time' = '18:00'
          from public.templates where id = v_t), '7: Wiederherstellen falsch';

  -- 8) Vorlage aus Auftrag (Mitarbeiter, privat) übernimmt Zeiten, Checkliste, Geräte
  perform set_config('request.jwt.claims', json_build_object('sub', v_w, 'role', 'authenticated')::text, true);
  v_c := public.template_from_order(v_ord, 'Aus Winterkonzert', 'privat');
  assert (select content->>'start_time' = '18:00' and (content->>'duration_min')::int = 150 and (content->>'setup_min')::int = 90
            and jsonb_array_length(content->'checklist') = 2 and jsonb_array_length(content->'items') = 1
          from public.templates where id = v_c), '8: Vorlage aus Auftrag unvollständig';

  -- 9) Checkliste in Auftrag übernehmen (Mitglied ohne Recht/Teilnahme → abgelehnt)
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.checklist_from_template(v_p, v_ord); exception when others then v_ok := true; end;
  assert v_ok, '9: Mitglied änderte fremden Auftrag';
  perform set_config('request.jwt.claims', json_build_object('sub', v_w, 'role', 'authenticated')::text, true);
  v_n := public.checklist_from_template(v_t, v_ord2);
  assert v_n = 2, '9: Checkliste nicht übernommen';

  -- 10) Kopie, Favorit, Archiv, AK-Info-Suche
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_c := public.template_copy(v_t);
  assert (select scope = 'privat' and owner_id = v_m and title like 'Kopie:%' from public.templates where id = v_c), '10: Kopie falsch';
  perform public.template_favorite(v_t, true);
  assert exists (select 1 from public.template_favorites where user_id = v_m and template_id = v_t), '10: Favorit fehlt';
  assert (select count(*) = 1 from public.find_order_templates('schulkon') f where f.id = v_t), '10: Suche findet Vorlage nicht';
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  perform public.template_archive(v_t, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  assert not exists (select 1 from public.templates t where t.id = v_t and public.can_see_template(t)), '10: archivierte Vorlage sichtbar';
  assert not exists (select 1 from public.find_order_templates('schulkon') f where f.id = v_t), '10: archivierte Vorlage gefunden';
  -- die eigene private Kopie bleibt auffindbar
  assert exists (select 1 from public.find_order_templates('schulkon') f where f.id = v_c), '10: eigene Kopie nicht gefunden';

  -- 11) Direktes Schreiben gesperrt; Protokoll vorhanden
  execute 'set local role authenticated';
  v_ok := false; begin insert into public.templates (type_id, title, scope, status) values (v_check, 'Direkt', 'privat', 'freigegeben'); exception when others then v_ok := true; end;
  assert v_ok, '11: Direktes Schreiben erlaubt';
  assert not exists (select 1 from public.templates where id = v_t), '11: RLS zeigt archivierte Vorlage';
  execute 'reset role';
  assert (select count(*) >= 4 from public.audit_log where action like 'template.%' and entity_id = v_t::text), '11: Protokoll fehlt';

  raise exception 'ALLE_TESTS_BESTANDEN';
end;
$$;
