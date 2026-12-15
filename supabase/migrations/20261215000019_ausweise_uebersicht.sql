-- AK Technik Center – Phase 7: Übersicht für die Ausweisverwaltung und Ausstellen auf Knopfdruck.

-- Alle aktiven Mitglieder (und der Owner) mit aktueller Karte und letztem Scan – nur für Verwalter.
create function public.badge_overview() returns table (
  user_id uuid, name text, member_number text, role text, is_owner boolean,
  card_id uuid, card_number text, card_status text, status_reason text, issued_at timestamptz, printed_at timestamptz,
  last_scan timestamptz)
language sql stable security definer set search_path = ''
as $$
  select p.id, trim(p.first_name || ' ' || p.last_name), p.member_number,
         case when p.is_owner then 'Owner' else r.name end, p.is_owner,
         c.id, c.card_number, c.status, c.status_reason, c.issued_at, c.printed_at,
         (select max(s.scanned_at) from public.badge_scans s where s.card_id = c.id and s.valid)
    from public.profiles p
    left join public.roles r on r.id = p.role_id
    left join public.badge_cards c on c.user_id = p.id and c.kind = 'mitglied' and c.status <> 'ersetzt'
   where public.has_permission('badges.manage') and (p.status = 'active' or p.is_owner)
   order by p.last_name, p.first_name;
$$;

-- Karte für ein Mitglied ausstellen (falls noch keine existiert)
create function public.badge_issue(p_user uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare c public.badge_cards;
begin
  if not public.has_permission('badges.manage') then
    raise exception 'Keine Berechtigung (badges.manage)' using errcode = '42501';
  end if;
  c := public.badge_member_card(p_user);
  if c.id is null then raise exception 'Nur aktive Mitglieder bekommen einen Ausweis'; end if;
  return c.id;
end;
$$;

revoke all on function public.badge_overview(), public.badge_issue(uuid) from public, anon;
grant execute on function public.badge_overview(), public.badge_issue(uuid) to authenticated;

create or replace function public.health_check() returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('ok', true, 'db_time', now(), 'schema_version', '20261215000019');
$$;
