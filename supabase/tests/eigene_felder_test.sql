-- Datenbanktest Phase 10 (Eigene Felder und Status). Wird zurückgerollt. Braucht ein Owner-Konto.
do $$
declare v_o uuid; v_a uuid := gen_random_uuid(); v_m uuid := gen_random_uuid(); f_num uuid; f_sel uuid; f_yes uuid; c_wait uuid; v_order uuid; r jsonb; v_ok boolean;
begin
  select id into v_o from public.profiles where is_owner;
  insert into auth.users (id, email) values (v_a, 'cf-a@test.invalid'), (v_m, 'cf-m@test.invalid');
  update public.profiles set status = 'active', role_id = (select id from public.roles where key = 'admin') where id = v_a;
  update public.profiles set status = 'active', role_id = (select id from public.roles where key = 'mitglied') where id = v_m;

  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.custom_field_save(null, 'order', 'Mikros', 'zahl', null, '', true); exception when others then v_ok := true; end;
  assert v_ok, '1: Admin legt Felder an';

  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated')::text, true);
  f_num := public.custom_field_save(null, 'order', 'Anzahl Mikrofone', 'zahl', null, '', true);
  f_sel := public.custom_field_save(null, 'order', 'Bühne', 'auswahl', array['Aula', 'Turnhalle', ''], '', true);
  f_yes := public.custom_field_save(null, 'order', 'Strom vorhanden', 'janein', null, '', true);
  c_wait := public.custom_status_save(null, 'order', 'Wartet auf Hausmeister', 'planung', true);
  perform public.status_override_save('order', 'offen', 'Angefragt');
  r := public.system_state_public();
  assert r -> 'status_labels' ->> 'order:offen' = 'Angefragt' and jsonb_array_length(r -> 'custom_statuses') >= 1, '2: Katalog falsch';

  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  v_order := public.save_order(null, jsonb_build_object('title', 'Testkonzert', 'starts_at', now() + interval '10 days', 'ends_at', now() + interval '10 days 2 hours'));
  perform public.set_custom_values('order', v_order, jsonb_build_object(f_num::text, '4', f_sel::text, 'Aula', f_yes::text, 'on'));
  assert (select custom ->> f_num::text = '4' and custom ->> f_sel::text = 'Aula' and (custom ->> f_yes::text)::boolean from public.orders where id = v_order), '3: Werte falsch';
  v_ok := false; begin perform public.set_custom_values('order', v_order, jsonb_build_object(f_num::text, 'viele')); exception when others then v_ok := true; end;
  assert v_ok, '4: Text in Zahlenfeld';
  v_ok := false; begin perform public.set_custom_values('order', v_order, jsonb_build_object(f_sel::text, 'Keller')); exception when others then v_ok := true; end;
  assert v_ok, '5: Ungültige Auswahl';

  perform public.set_custom_status('order', v_order, c_wait);
  assert (select status = 'planung' and custom_status_id = c_wait from public.orders where id = v_order), '6: Zusatzstatus/Grundstatus falsch';
  perform public.set_order_status(v_order, 'freigegeben');
  assert (select custom_status_id is null from public.orders where id = v_order), '7: Zusatzstatus bleibt trotz anderem Grundstatus';

  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.set_custom_values('order', v_order, '{}'::jsonb); exception when others then v_ok := true; end;
  assert v_ok, '8: Mitglied ändert Auftragsfelder';
  raise exception 'ALLE_TESTS_BESTANDEN';
end $$;
