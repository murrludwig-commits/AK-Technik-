-- AK Technik Center – Phase 7: Daten für Druck und Bild-Export (nur Ausweis-Verwalter).
-- Liefert alles, was auf die Karte gehört, inklusive festem Karten-Code; vermerkt optional den Druck.
create function public.badge_print_data(p_cards uuid[], p_mark_printed boolean) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_out jsonb;
begin
  if not public.has_permission('badges.manage') then
    raise exception 'Keine Berechtigung (badges.manage)' using errcode = '42501';
  end if;
  if coalesce(array_length(p_cards, 1), 0) > 60 then raise exception 'Höchstens 60 Karten auf einmal'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'card_number', c.card_number, 'kind', c.kind, 'status', c.status, 'print_code', c.print_code,
      'name', coalesce(nullif(trim(p.first_name || ' ' || p.last_name), ''), c.visitor_name),
      'member_number', p.member_number, 'is_owner', coalesce(p.is_owner, false),
      'role', case when p.is_owner then 'Owner' when c.kind = 'besucher' then 'Besucher' else r.name end,
      'role_key', case when p.is_owner then 'owner' when c.kind = 'besucher' then 'besucher' else r.key end,
      'class', coalesce(p.class_label, p.class_level::text), 'area', p.area, 'avatar_path', p.avatar_path,
      'entry_date', p.entry_date, 'valid_until', case when c.kind = 'besucher' then to_jsonb(c.valid_until) else to_jsonb(public.badge_valid_until(p)) end,
      'valid_from', c.valid_from, 'visitor_org', c.visitor_org, 'visitor_purpose', c.visitor_purpose)
      order by coalesce(p.last_name, c.visitor_name)), '[]'::jsonb)
    into v_out
    from public.badge_cards c
    left join public.profiles p on p.id = c.user_id
    left join public.roles r on r.id = p.role_id
   where c.id = any(p_cards) and c.status <> 'ersetzt';
  if p_mark_printed then
    update public.badge_cards set printed_at = now() where id = any(p_cards) and status = 'aktiv';
    perform public.write_audit('badge.print', 'badge_card', null, null,
      jsonb_build_object('karten', (select jsonb_agg(card_number) from public.badge_cards where id = any(p_cards))), '{}'::jsonb);
  end if;
  return v_out;
end;
$$;
revoke all on function public.badge_print_data(uuid[], boolean) from public, anon;
grant execute on function public.badge_print_data(uuid[], boolean) to authenticated;

create or replace function public.health_check() returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('ok', true, 'db_time', now(), 'schema_version', '20261215000020');
$$;
