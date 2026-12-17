-- Datenbanktest: Owner erst nach dem Austritt unsichtbar. Wird zurückgerollt (ALLE_TESTS_BESTANDEN).
-- Voraussetzung: Owner mit Austrittsjahr in der Zukunft.
do $$
declare v_o uuid; v_m uuid := gen_random_uuid(); v_conv uuid; v_msg uuid; n int;
begin
  select id into v_o from public.profiles where is_owner;
  update public.profiles set graduation_year = extract(year from now())::int + 1 where id = v_o;
  perform public.sync_owner_visibility();
  assert not public.owner_invisible(), '1: Owner vor dem Austritt unsichtbar';
  assert public.owner_id() is null, '2: owner_id liefert Owner trotz Sichtbarkeit';
  assert not (select hidden_from_member_list from public.profiles where id = v_o), '3: Owner aus Mitgliederliste ausgeblendet';
  insert into auth.users (id, email) values (v_m, 'ov@test.invalid');
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.admin_set_status(v_m, 'active');
  select id into v_conv from public.conversations where kind = 'zentral' limit 1;
  insert into public.messages (conversation_id, sender_id, body) values (v_conv, v_o, 'OV-Test') returning id into v_msg;
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  select count(*) into n from public.messages where id = v_msg;
  assert n = 1, '4: Mitglied sieht Owner-Nachricht nicht';
  execute 'reset role';
  update public.profiles set graduation_year = 2025 where id = v_o;
  assert public.owner_invisible() and public.owner_id() = v_o, '5: nach Austritt nicht unsichtbar';
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  select count(*) into n from public.messages where id = v_msg;
  assert n = 0, '6: nach Austritt Owner-Nachricht sichtbar';
  execute 'reset role';
  perform public.sync_owner_visibility();
  assert (select hidden_from_member_list from public.profiles where id = v_o), '7: nach Austritt nicht ausgeblendet';
  raise exception 'ALLE_TESTS_BESTANDEN';
end $$;
