-- Datenbanktest Packliste. Wird zurückgerollt (ALLE_TESTS_BESTANDEN).
do $$
declare
  v_o uuid; v_a uuid := gen_random_uuid(); v_m uuid := gen_random_uuid(); v_x uuid := gen_random_uuid();
  v_ord uuid; v_ord2 uuid; v_i1 uuid; v_i2 uuid; v_i3 uuid; v_tag text; v_r1 uuid; v_tpl uuid; r jsonb; v_ok boolean;
begin
  select id into v_o from public.profiles where is_owner;
  if v_o is null then v_o := gen_random_uuid(); insert into auth.users (id, email) values (v_o, 'o@test.invalid'); end if;
  insert into auth.users (id, email) values (v_a, 'pa@test.invalid'), (v_m, 'pm@test.invalid'), (v_x, 'px@test.invalid');
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated')::text, true);
  perform public.admin_set_status(v_a, 'active');
  perform public.admin_set_role(v_a, (select id from public.roles where key = 'admin'));
  perform public.admin_set_status(v_m, 'active');
  perform public.admin_set_status(v_x, 'active');
  insert into public.items (inventory_number, name) values ('PT-1', 'Testmischpult') returning id, tag_code into v_i1, v_tag;
  insert into public.items (inventory_number, name) values ('PT-2', 'Testbeamer') returning id into v_i2;
  insert into public.items (inventory_number, name) values ('PT-3', 'Testkabel') returning id into v_i3;

  -- Admin legt Auftrag an, M ist Leitung, Mischpult reserviert
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  v_ord := public.save_order(null, jsonb_build_object('title', 'Packtest', 'lead_id', v_m,
            'starts_at', now() + interval '10 days', 'ends_at', now() + interval '10 days 3 hours'));
  v_r1 := public.reserve_for_order(v_ord, v_i1, 1);

  -- 1) Aus Vorlage übernehmen: Beamer neu, Mischpult übersprungen
  insert into public.templates (type_id, title, scope, owner_id, status, content)
  values ((select id from public.template_types where kind = 'auftrag' order by sort limit 1), 'Packvorlage', 'gemeinsam', v_a, 'freigegeben',
          jsonb_build_object('items', jsonb_build_array(jsonb_build_object('item_id', v_i1, 'qty', 1), jsonb_build_object('item_id', v_i2, 'qty', 1))))
  returning id into v_tpl;
  r := public.packlist_from_template(v_ord, v_tpl);
  assert (r->>'added')::int = 1 and (r->>'skipped')::int = 1, '1: Vorlage falsch übernommen: ' || r::text;

  -- 2) Doppelbuchung: zweiter Auftrag zur gleichen Zeit bekommt den Beamer nicht
  v_ord2 := public.save_order(null, jsonb_build_object('title', 'Paralleltest',
            'starts_at', now() + interval '10 days 1 hour', 'ends_at', now() + interval '10 days 2 hours'));
  r := public.packlist_from_template(v_ord2, v_tpl);
  assert (r->>'added')::int = 0 and jsonb_array_length(r->'notes') = 2, '2: Doppelbuchung nicht verhindert: ' || r::text;

  -- 3) Fremdes Mitglied darf nicht abhaken
  perform set_config('request.jwt.claims', json_build_object('sub', v_x, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.packlist_mark(v_r1, 'gepackt', true); exception when others then v_ok := true; end;
  assert v_ok, '3: Fremder konnte abhaken';
  v_ok := false; begin perform public.packlist_scan(v_ord, v_tag, 'auto'); exception when others then v_ok := true; end;
  assert v_ok, '4: Fremder konnte scannen';

  -- 5) Leitung: Zurück vor Eingepackt geht nicht
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.packlist_mark(v_r1, 'zurueck', true); exception when others then v_ok := true; end;
  assert v_ok, '5: Zurück ohne Einpacken möglich';

  -- 6) Scan (auto) packt ein, zweiter Scan bringt zurück, dritter meldet „schon zurück“
  r := public.packlist_scan(v_ord, v_tag, 'auto');
  assert (r->>'ok')::boolean and r->>'step' = 'gepackt', '6: Scan packt nicht ein: ' || r::text;
  assert (select packed_by from public.reservations where id = v_r1) = v_m, '7: Eingepackt-von fehlt';
  r := public.packlist_scan(v_ord, 'pt-1', 'zurueck');
  assert r->>'step' = 'zurueck', '8: Scan per Inventarnummer bringt nicht zurück: ' || r::text;
  r := public.packlist_scan(v_ord, v_tag, 'auto');
  assert (r->>'already')::boolean, '9: Doppelscan nicht erkannt';

  -- 10) Gerät nicht auf der Liste / unbekannter Code
  r := public.packlist_scan(v_ord, 'PT-3', 'auto');
  assert not (r->>'ok')::boolean and r->>'text' like '%nicht auf der Packliste%', '10: Fremdgerät akzeptiert';
  r := public.packlist_scan(v_ord, 'gibtsnicht', 'auto');
  assert not (r->>'ok')::boolean, '11: Unbekannter Code akzeptiert';

  -- 12) Beamer eingepackt, nicht zurück → nach Abschluss Meldung an Leitung (M) und Inventar-Verantwortliche
  perform public.packlist_mark((select id from public.reservations where order_id = v_ord and item_id = v_i2 and cancelled_at is null), 'gepackt', true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  perform public.set_order_status(v_ord, 'abgeschlossen');
  assert exists (select 1 from public.notifications where user_id = v_m and kind = 'packliste' and body like '%Testbeamer%'
                   and body not like '%Testmischpult%'), '12: Keine Fehlt-Meldung an die Leitung';
  assert not exists (select 1 from public.notifications where user_id = v_x and kind = 'packliste'), '13: Meldung an Unbeteiligten';
  assert exists (select 1 from public.order_history where order_id = v_ord and kind = 'packliste_fehlt'), '14: Fehlt nicht im Verlauf';

  -- 15) Nachträglich zurückbringen geht noch
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  perform public.packlist_mark((select id from public.reservations where order_id = v_ord and item_id = v_i2 and cancelled_at is null), 'zurueck', true);
  assert (select count(*) from public.reservations where order_id = v_ord and returned_at is not null) = 2, '15: Nachträgliche Rückgabe fehlt';

  raise exception 'ALLE_TESTS_BESTANDEN';
end;
$$;
