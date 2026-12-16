-- ===============================================================
-- Gerät als defekt melden – für alle, die das Inventar sehen dürfen.
-- (Zustand ändern bleibt sonst „Inventar bearbeiten“ vorbehalten.)
-- Die Inventar-Verantwortlichen werden über den bestehenden Trigger benachrichtigt.
-- ===============================================================
create function public.report_item_defect(p_id uuid, p_note text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_old text; v_name text;
begin
  if not public.has_permission('inventory.view') then
    raise exception 'Keine Berechtigung (inventory.view)' using errcode = '42501';
  end if;
  select condition into v_old from public.items where id = p_id and archived_at is null for update;
  if not found then raise exception 'Gerät nicht gefunden'; end if;
  if v_old in ('defekt', 'in_reparatur') then
    raise exception 'Das Gerät ist bereits als „%“ eingetragen.', case v_old when 'defekt' then 'defekt' else 'in Reparatur' end;
  end if;
  select trim(first_name || ' ' || last_name) into v_name from public.profiles where id = auth.uid();
  update public.items set condition = 'defekt' where id = p_id;
  perform public.log_item(p_id, 'condition', jsonb_build_object('von', v_old, 'nach', 'defekt',
    'notiz', left('Gemeldet von ' || coalesce(nullif(v_name, ''), 'Mitglied') || coalesce(': ' || nullif(trim(p_note), ''), ''), 300)));
end;
$$;
revoke all on function public.report_item_defect(uuid, text) from public, anon;
grant execute on function public.report_item_defect(uuid, text) to authenticated;
