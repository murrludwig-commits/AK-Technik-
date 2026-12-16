-- Datenbanktest Phase 10 (Backups): Wiederherstellung gelöschter Einträge. Wird zurückgerollt. Braucht ein Owner-Konto.
do $$
declare v_row jsonb; v_id uuid; r jsonb; v_o uuid; v_ok boolean := false;
begin
  select id into v_o from public.profiles where is_owner;
  select to_jsonb(c), c.id into v_row, v_id from public.item_categories c order by name limit 1;
  delete from public.item_categories where id = v_id;
  r := public.backup_restore_rows('item_categories', jsonb_build_array(v_row, v_row), v_o);
  assert (r ->> 'restored')::int = 1 and exists (select 1 from public.item_categories where id = v_id), '1: Nicht zurückgeholt';
  r := public.backup_restore_rows('item_categories', jsonb_build_array(v_row), v_o);
  assert (r ->> 'restored')::int = 0, '2: Vorhandener Eintrag verändert/doppelt';
  begin perform public.backup_restore_rows('profiles', '[]'::jsonb, v_o); exception when others then v_ok := true; end;
  assert v_ok, '3: Konten wiederherstellbar';
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated')::text, true);
  r := public.backup_list();
  assert (r -> 'zeitplan' ->> 'aktiv')::boolean, '4: Zeitplan fehlt';
  raise exception 'ALLE_TESTS_BESTANDEN';
end $$;
