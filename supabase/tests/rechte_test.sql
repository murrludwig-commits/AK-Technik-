-- Datenbanktest für Phase 1a: Rechte, Owner-Regeln, Einladungen, Austritt.
-- Läuft komplett in einem DO-Block und macht am Ende alles rückgängig
-- (Abschluss mit der Meldung ALLE_TESTS_BESTANDEN). Jede andere Meldung = Fehler.
do $$
declare
  v_owner uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();
  v_member uuid := gen_random_uuid();
  v_pending uuid := gen_random_uuid();
  v_invited uuid := gen_random_uuid();
  v_role_admin uuid; v_role_mitglied uuid; v_role_mitarbeiter uuid;
  v_token text; v_ok boolean; v_n int;
begin
  select id into v_role_admin from public.roles where key = 'admin';
  select id into v_role_mitglied from public.roles where key = 'mitglied';
  select id into v_role_mitarbeiter from public.roles where key = 'mitarbeiter';

  -- Nur auf einer Datenbank ohne Owner aussagekräftig (erstes Konto = Owner).
  assert not exists (select 1 from public.profiles where is_owner), 'Test erwartet eine Datenbank ohne Owner';

  -- 1) Erstes Konto wird Owner, aktiv, aus Mitgliederliste ausgeblendet
  insert into auth.users (id, email, raw_user_meta_data) values (v_owner, 'owner@test.local', '{"first_name":"O"}');
  assert (select is_owner and status = 'active' and hidden_from_member_list from public.profiles where id = v_owner), '1: Owner falsch angelegt';

  -- 2) Zweites Konto ohne Einladung: wartet auf Freigabe, hat keine Rechte
  insert into auth.users (id, email, raw_user_meta_data) values (v_pending, 'p@test.local', '{}');
  assert (select status = 'pending' and not is_owner from public.profiles where id = v_pending), '2: Pending falsch';

  perform set_config('request.jwt.claims', json_build_object('sub', v_pending, 'role', 'authenticated')::text, true);
  assert not public.has_permission('inventory.view'), '2: Pending darf nichts';

  -- 3) Owner hat alle Rechte und erstellt Einladung
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  assert public.has_permission('roles.manage') and public.has_permission('stats.view'), '3: Owner hat nicht alle Rechte';
  v_token := public.create_invitation(v_role_mitglied, null, 'Test', 7);
  assert (public.check_invitation(v_token) ->> 'valid')::boolean, '3: Einladung ungültig';
  assert not (public.check_invitation('falsch') ->> 'valid')::boolean, '3: Falscher Token gültig';

  -- 4) Registrierung mit Einladung: aktiv mit Rolle; Einladung verbraucht
  insert into auth.users (id, email, raw_user_meta_data)
  values (v_invited, 'i@test.local', json_build_object('invitation_token', v_token, 'class_level', '7')::jsonb);
  assert (select status = 'active' and role_id = v_role_mitglied from public.profiles where id = v_invited), '4: Eingeladener falsch';
  assert not (public.check_invitation(v_token) ->> 'valid')::boolean, '4: Einladung doppelt nutzbar';
  assert (select graduation_year = public.default_graduation_year(7) from public.profiles where id = v_invited), '4: Abschlussjahr falsch';

  -- 5) Owner gibt Pending frei, ernennt Admin
  insert into auth.users (id, email) values (v_admin, 'a@test.local');
  insert into auth.users (id, email) values (v_member, 'm@test.local');
  perform public.admin_set_status(v_admin, 'active');
  perform public.admin_set_role(v_admin, v_role_admin);
  perform public.admin_set_status(v_member, 'active');
  assert (select role_id = v_role_mitglied from public.profiles where id = v_member), '5: Standardrolle fehlt';

  -- 6) Admin: darf verwalten, aber weder Owner noch Admins anfassen, keine Admins ernennen
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  assert public.has_permission('users.manage'), '6: Admin ohne users.manage';
  assert not public.has_permission('roles.manage'), '6: Admin hat roles.manage';
  perform public.admin_set_role(v_member, v_role_mitarbeiter);
  v_ok := false; begin perform public.admin_set_role(v_member, v_role_admin); exception when others then v_ok := true; end;
  assert v_ok, '6: Admin konnte Admin ernennen';
  v_ok := false; begin perform public.admin_set_status(v_owner, 'blocked'); exception when others then v_ok := true; end;
  assert v_ok, '6: Admin konnte Owner sperren';
  v_ok := false; begin perform public.set_role_permission(v_role_mitglied, 'users.manage', true); exception when others then v_ok := true; end;
  assert v_ok, '6: Admin konnte Rollenrechte ändern';

  -- 7) Mitglied: keine Verwaltungsrechte; gesperrt = gar keine Rechte
  perform set_config('request.jwt.claims', json_build_object('sub', v_member, 'role', 'authenticated')::text, true);
  assert not public.has_permission('users.view'), '7: Mitglied sieht Benutzer';
  v_ok := false; begin perform public.admin_set_status(v_invited, 'blocked'); exception when others then v_ok := true; end;
  assert v_ok, '7: Mitglied konnte sperren';
  v_ok := false; begin perform public.create_invitation(v_role_mitglied, null, null, 7); exception when others then v_ok := true; end;
  assert v_ok, '7: Mitglied konnte einladen';

  -- 8) Individuelles Recht (zeitlich begrenzt) durch Owner
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  perform public.set_user_override(v_member, 'users.view', true, now() + interval '1 day');
  perform set_config('request.jwt.claims', json_build_object('sub', v_member, 'role', 'authenticated')::text, true);
  assert public.has_permission('users.view'), '8: Einzelrecht wirkt nicht';
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  perform public.set_user_override(v_member, 'users.view', true, now() - interval '1 minute');
  perform set_config('request.jwt.claims', json_build_object('sub', v_member, 'role', 'authenticated')::text, true);
  assert not public.has_permission('users.view'), '8: Abgelaufenes Einzelrecht wirkt noch';

  -- 9) Sperren entzieht alle Rechte
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  perform public.admin_set_status(v_member, 'blocked');
  perform set_config('request.jwt.claims', json_build_object('sub', v_member, 'role', 'authenticated')::text, true);
  assert not public.has_permission('inventory.view'), '9: Gesperrter hat Rechte';

  -- 10) Austritt: Abschlussjahr 2026 → am 1.8.2026 ehemalig; Verlängerung schützt; Owner nie
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  update public.profiles set graduation_year = 2026 where id in (v_invited, v_admin, v_owner);
  perform public.owner_extend_membership(v_admin, date '2026-09-30');
  v_n := public.run_membership_expiry(date '2026-07-31');
  assert (select status = 'active' from public.profiles where id = v_invited), '10: Austritt zu früh';
  v_n := public.run_membership_expiry(date '2026-08-01');
  assert (select status = 'alumni' and exit_date = date '2026-07-31' from public.profiles where id = v_invited), '10: Austritt fehlt';
  assert (select status = 'active' from public.profiles where id = v_admin), '10: Verlängerung ignoriert';
  assert (select status = 'active' from public.profiles where id = v_owner), '10: Owner ausgetreten';

  -- 11) Abschlussjahr-Berechnung (Schuljahr wechselt am 1. August)
  assert public.default_graduation_year(9, date '2026-12-14') = 2027, '11a';
  assert public.default_graduation_year(5, date '2026-12-14') = 2031, '11b';
  assert public.default_graduation_year(9, date '2026-06-01') = 2026, '11c';

  -- 12) Protokolle sind unveränderlich und wurden geschrieben
  assert (select count(*) from public.audit_log where entity_id in (v_member::text, v_admin::text)) >= 5, '12: Protokoll fehlt';
  v_ok := false; begin delete from public.audit_log where entity_id = v_member::text; exception when others then v_ok := true; end;
  assert v_ok, '12: Protokoll löschbar';

  raise exception 'ALLE_TESTS_BESTANDEN';
end;
$$;
