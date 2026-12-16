-- Datenbanktest Phase 11 (Telefonie). Wird zurückgerollt.
do $$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); c uuid := gen_random_uuid(); x uuid := gen_random_uuid();
  v_dm uuid; v_grp uuid; v_call uuid; v_call2 uuid; v_ok boolean; n int; r jsonb;
begin
  insert into auth.users (id, email) values (a, 'tel-a@test.invalid'), (b, 'tel-b@test.invalid'), (c, 'tel-c@test.invalid'), (x, 'tel-x@test.invalid');
  update public.profiles set status = 'active', role_id = (select id from public.roles where key = 'mitglied'),
         first_name = 'T', last_name = right(email, 12), person_type = 'lehrer' where id in (a, b, c, x);

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  v_dm := public.chat_open_direct(b);
  v_grp := public.chat_create_group('Telefon-Test', array[b, c]);

  -- 1. Im AK-Chat für alle keine Anrufe
  v_ok := false; begin perform public.call_start((select id from public.conversations where kind = 'zentral'), false); exception when others then v_ok := true; end;
  assert v_ok, '1: Anruf im zentralen Chat möglich';

  -- 2. Einzelanruf: B klingelt und bekommt eine Meldung
  v_call := public.call_start(v_dm, true);
  assert (select state from public.call_participants where call_id = v_call and user_id = b) = 'klingelt', '2: B klingelt nicht';
  assert exists (select 1 from public.notifications where user_id = b and kind = 'anruf' and link = '/anruf/' || v_call), '3: Keine Anrufmeldung an B';

  -- 4. Fremde sehen den Anruf nicht und dürfen den Signal-Kanal nicht nutzen
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  select count(*) into n from public.calls where id = v_call;  assert n = 0, '4: Fremder sieht Anruf';
  assert not public.can_use_call_topic('call:' || v_call), '5: Fremder darf Signal-Kanal nutzen';
  v_ok := false; begin perform public.call_join(v_call); exception when others then v_ok := true; end;
  assert v_ok, '6: Fremder konnte beitreten';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  assert public.can_use_call_topic('call:' || v_call), '7: Teilnehmer darf Signal-Kanal nicht nutzen';
  assert not public.can_use_call_topic('call:kaputt'), '8: Ungültiger Kanalname akzeptiert';
  execute 'reset role';

  -- 9. B nimmt an, Anruf läuft; A legt auf → Anruf endet
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.call_join(v_call);
  assert (select answered_at is not null from public.calls where id = v_call), '9: Anruf nicht als angenommen markiert';
  r := public.call_state(v_call);
  assert jsonb_array_length(r -> 'participants') = 2 and (r ->> 'video')::boolean, '10: Anrufzustand falsch';
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.call_leave(v_call);
  assert (select ended_at is not null from public.calls where id = v_call), '11: Anruf nach Auflegen nicht beendet';

  -- 12. Gruppenanruf: B lehnt ab, C geht nicht ran, A legt auf → C verpasst (mit Meldung)
  v_call2 := public.call_start(v_grp, false);
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.call_decline(v_call2);
  assert (select ended_at is null from public.calls where id = v_call2), '12: Anruf endet, obwohl C noch klingelt';
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.call_leave(v_call2);
  assert (select state from public.call_participants where call_id = v_call2 and user_id = c) = 'verpasst', '13: C nicht als verpasst markiert';
  assert exists (select 1 from public.notifications where user_id = c and kind = 'anruf' and title like 'Verpasster Anruf%'), '14: Keine Verpasst-Meldung an C';

  -- 15. „Nicht stören“: klingelt nicht, Anruf kommt nicht zustande
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.call_set_availability('nicht_stoeren');
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  v_ok := false; begin perform public.call_start(v_dm, false); exception when others then v_ok := true; end;
  assert v_ok, '15: Anruf trotz „Nicht stören“ gestartet';

  -- 16. Verlauf
  select count(*) into n from public.call_history();
  assert n >= 2, '16: Verlauf unvollständig';

  raise exception 'ALLE_TESTS_BESTANDEN';
end $$;
