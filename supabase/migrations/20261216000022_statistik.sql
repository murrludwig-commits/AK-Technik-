-- Phase 9: Statistiken und Berichte.
-- Alle Zahlen werden live aus den echten Tabellen berechnet (keine gespeicherten oder erfundenen Werte).
-- Allgemeine Zahlen sehen alle mit stats.view; Zahlen zu einzelnen Personen nur mit stats.people (oder Owner).
-- Jede Person sieht zusätzlich immer ihre eigene Aktivität.

insert into public.permissions (key, label, category, description, phase, sort) values
  ('stats.people', 'Personen-Statistiken ansehen', 'Statistik', 'Aktivität einzelner Mitglieder (Aufträge, Stunden, Aufgaben) auswerten', 9, 805)
on conflict (key) do nothing;
insert into public.role_permissions (role_id, permission_key)
select r.id, 'stats.people' from public.roles r where r.key = 'admin' on conflict do nothing;
update public.permissions set description = 'Allgemeine Statistiken und Berichte ohne Personenbezug' where key = 'stats.view';

-- Aktivität einer Person im Zeitraum [p_from, p_to) (intern, ohne Rechteprüfung)
create function public.stats_person(p_user uuid, p_from timestamptz, p_to timestamptz) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'auftraege_geleitet', (select count(*) from public.orders o
                            where o.lead_id = p_user and o.starts_at >= p_from and o.starts_at < p_to and o.status <> 'abgebrochen'),
    'auftraege_dabei', (select count(*) from public.order_members m join public.orders o on o.id = m.order_id
                         where m.user_id = p_user and o.starts_at >= p_from and o.starts_at < p_to and o.status <> 'abgebrochen'),
    'stunden', (select coalesce(sum(m.hours), 0) from public.order_members m join public.orders o on o.id = m.order_id
                 where m.user_id = p_user and o.starts_at >= p_from and o.starts_at < p_to and o.status <> 'abgebrochen'),
    'aufgaben_erledigt', (select count(*) from public.tasks t join public.task_assignees a on a.task_id = t.id
                           where a.user_id = p_user and t.status = 'erledigt' and t.completed_at >= p_from and t.completed_at < p_to),
    'aufgaben_offen', (select count(*) from public.tasks t join public.task_assignees a on a.task_id = t.id
                        where a.user_id = p_user and t.status not in ('erledigt', 'abgebrochen')),
    'aufgaben_minuten', (select coalesce(sum(minutes), 0) from public.task_time
                          where user_id = p_user and worked_on >= (p_from at time zone 'Europe/Berlin')::date
                            and worked_on < (p_to at time zone 'Europe/Berlin')::date),
    'termine_zugesagt', (select count(*) from public.event_attendees a join public.events e on e.id = a.event_id
                          where a.user_id = p_user and a.response = 'zugesagt' and not e.cancelled
                            and e.starts_at >= p_from and e.starts_at < p_to));
$$;
revoke all on function public.stats_person(uuid, timestamptz, timestamptz) from public, anon, authenticated;

create function public.stats_overview(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_from timestamptz; v_to timestamptz; v_people boolean; v_out jsonb; v_months jsonb;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  if not public.has_permission('stats.view') then raise exception 'Keine Berechtigung (stats.view)' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Ungültiger Zeitraum'; end if;
  if p_to - p_from > 3660 then raise exception 'Der Zeitraum darf höchstens 10 Jahre umfassen'; end if;
  v_from := p_from::timestamp at time zone 'Europe/Berlin';
  v_to := (p_to + 1)::timestamp at time zone 'Europe/Berlin';   -- Ende einschließlich
  v_people := public.is_owner() or public.has_permission('stats.people');

  -- Verlauf: jeder Monat des Zeitraums (höchstens die letzten 24)
  select coalesce(jsonb_agg(jsonb_build_object(
      'monat', to_char(m, 'YYYY-MM'),
      'auftraege', (select count(*) from public.orders o where o.status <> 'abgebrochen'
                     and o.starts_at >= (m::timestamp at time zone 'Europe/Berlin')
                     and o.starts_at < ((m + interval '1 month')::timestamp at time zone 'Europe/Berlin')),
      'abgeschlossen', (select count(*) from public.orders o where o.status = 'abgeschlossen'
                         and o.closed_at >= (m::timestamp at time zone 'Europe/Berlin')
                         and o.closed_at < ((m + interval '1 month')::timestamp at time zone 'Europe/Berlin')),
      'neue_mitglieder', (select count(*) from public.profiles p where not p.is_owner
                           and p.entry_date >= m::date and p.entry_date < (m + interval '1 month')::date),
      'austritte', (select count(*) from public.profiles p where not p.is_owner
                     and p.exit_date >= m::date and p.exit_date < (m + interval '1 month')::date),
      'anschaffungen_eur', (select coalesce(sum(i.purchase_price * i.quantity), 0) from public.items i
                             where i.purchase_date >= m::date and i.purchase_date < (m + interval '1 month')::date),
      'nachrichten', (select count(*) from public.messages x where x.deleted_at is null
                       and x.created_at >= (m::timestamp at time zone 'Europe/Berlin')
                       and x.created_at < ((m + interval '1 month')::timestamp at time zone 'Europe/Berlin')),
      'aufgaben_erledigt', (select count(*) from public.tasks t where t.status = 'erledigt'
                             and t.completed_at >= (m::timestamp at time zone 'Europe/Berlin')
                             and t.completed_at < ((m + interval '1 month')::timestamp at time zone 'Europe/Berlin'))
    ) order by m), '[]'::jsonb)
    into v_months
    from (select generate_series(greatest(date_trunc('month', p_from::timestamp), date_trunc('month', p_to::timestamp) - interval '23 months'),
                                 date_trunc('month', p_to::timestamp), interval '1 month') m) s;

  v_out := jsonb_build_object(
    'von', p_from, 'bis', p_to, 'erstellt', now(), 'personen_erlaubt', v_people,

    'mitglieder', jsonb_build_object(
      'aktiv', (select count(*) from public.profiles where status = 'active' and not is_owner),
      'ehemalig', (select count(*) from public.profiles where status = 'alumni' and not is_owner),
      'wartend', (select count(*) from public.profiles where status = 'pending'),
      'gesperrt', (select count(*) from public.profiles where status = 'blocked'),
      'eingetreten', (select count(*) from public.profiles where not is_owner and entry_date between p_from and p_to),
      'ausgetreten', (select count(*) from public.profiles where not is_owner and exit_date between p_from and p_to),
      'nach_rolle', (select coalesce(jsonb_agg(jsonb_build_object('name', r.name, 'n', x.n) order by x.n desc, r.name), '[]'::jsonb)
                       from (select role_id, count(*) n from public.profiles where status = 'active' and not is_owner group by role_id) x
                       join public.roles r on r.id = x.role_id),
      'nach_klasse', (select coalesce(jsonb_agg(jsonb_build_object('name', k, 'n', n) order by k), '[]'::jsonb)
                        from (select coalesce(class_level::text, 'ohne Klasse') k, count(*) n from public.profiles
                               where status = 'active' and not is_owner group by 1) x)),

    'auftraege', jsonb_build_object(
      'im_zeitraum', (select count(*) from public.orders where starts_at >= v_from and starts_at < v_to),
      'abgeschlossen', (select count(*) from public.orders where status = 'abgeschlossen' and starts_at >= v_from and starts_at < v_to),
      'abgebrochen', (select count(*) from public.orders where status = 'abgebrochen' and starts_at >= v_from and starts_at < v_to),
      'offen', (select count(*) from public.orders where status not in ('abgeschlossen', 'abgebrochen')),
      'ueberfaellig', (select count(*) from public.orders where status not in ('abgeschlossen', 'abgebrochen') and ends_at < now()),
      'bearbeitung_tage', (select round(avg(extract(epoch from (closed_at - created_at)) / 86400)::numeric, 1) from public.orders
                            where status = 'abgeschlossen' and closed_at >= v_from and closed_at < v_to),
      'nach_status', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb)
                        from (select status, count(*) n from public.orders where starts_at >= v_from and starts_at < v_to group by status) x),
      'nach_art', (select coalesce(jsonb_agg(jsonb_build_object('name', coalesce(t.name, 'ohne Art'), 'n', x.n) order by x.n desc), '[]'::jsonb)
                     from (select type_id, count(*) n from public.orders where starts_at >= v_from and starts_at < v_to
                             and status <> 'abgebrochen' group by type_id) x
                     left join public.order_types t on t.id = x.type_id),
      'stunden', (select coalesce(sum(m.hours), 0) from public.order_members m join public.orders o on o.id = m.order_id
                   where o.starts_at >= v_from and o.starts_at < v_to and o.status <> 'abgebrochen')),

    'termine', jsonb_build_object(
      'im_zeitraum', (select count(*) from public.events where not cancelled and kind <> 'ferien' and starts_at >= v_from and starts_at < v_to),
      'abgesagt', (select count(*) from public.events where cancelled and starts_at >= v_from and starts_at < v_to),
      'nach_kalender', (select coalesce(jsonb_agg(jsonb_build_object('name', c.name, 'n', x.n) order by x.n desc), '[]'::jsonb)
                          from (select calendar_key, count(*) n from public.events where not cancelled and kind <> 'ferien'
                                  and starts_at >= v_from and starts_at < v_to group by calendar_key) x
                          join public.calendars c on c.key = x.calendar_key)),

    'inventar', jsonb_build_object(
      'geraete', (select count(*) from public.items where archived_at is null),
      'stueck', (select coalesce(sum(quantity), 0) from public.items where archived_at is null),
      'wert', (select coalesce(sum(current_value * quantity), 0) from public.items where archived_at is null),
      'kaufwert', (select coalesce(sum(purchase_price * quantity), 0) from public.items where archived_at is null),
      'defekt', (select count(*) from public.items where archived_at is null and condition in ('beschaedigt', 'defekt', 'in_reparatur')),
      'vermisst', (select count(*) from public.items where archived_at is null and condition = 'vermisst'),
      'ausgemustert', (select count(*) from public.items where condition = 'ausgemustert' or archived_at is not null),
      'ausgeliehen', (select count(distinct item_id) from public.loans where returned_at is null),
      'ausleihen_im_zeitraum', (select count(*) from public.loans where loaned_at >= v_from and loaned_at < v_to),
      'reparaturen_im_zeitraum', (select count(*) from public.item_history where kind = 'condition'
                                   and data ->> 'nach' = 'in_reparatur' and occurred_at >= v_from and occurred_at < v_to),
      'reservierungen_im_zeitraum', (select count(*) from public.reservations where cancelled_at is null
                                      and lower(period) >= v_from and lower(period) < v_to),
      'nach_kategorie', (select coalesce(jsonb_agg(jsonb_build_object('name', coalesce(c.name, 'ohne Kategorie'), 'n', x.n, 'wert', x.w)
                                                    order by x.n desc), '[]'::jsonb)
                           from (select category_id, count(*) n, coalesce(sum(current_value * quantity), 0) w from public.items
                                  where archived_at is null group by category_id) x
                           left join public.item_categories c on c.id = x.category_id),
      'nach_zustand', (select coalesce(jsonb_object_agg(condition, n), '{}'::jsonb)
                         from (select condition, count(*) n from public.items where archived_at is null group by condition) x),
      'meist_ausgeliehen', (select coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'nummer', i.inventory_number, 'n', x.n)
                                                       order by x.n desc, i.name), '[]'::jsonb)
                              from (select item_id, count(*) n from public.loans where loaned_at >= v_from and loaned_at < v_to
                                     group by item_id order by count(*) desc limit 10) x
                              join public.items i on i.id = x.item_id),
      'meist_reserviert', (select coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'nummer', i.inventory_number, 'n', x.n)
                                                      order by x.n desc, i.name), '[]'::jsonb)
                             from (select item_id, count(*) n from public.reservations where cancelled_at is null
                                     and lower(period) >= v_from and lower(period) < v_to
                                    group by item_id order by count(*) desc limit 10) x
                             join public.items i on i.id = x.item_id)),

    'aufgaben', jsonb_build_object(
      'offen', (select count(*) from public.tasks where status not in ('erledigt', 'abgebrochen')),
      'ueberfaellig', (select count(*) from public.tasks where status not in ('erledigt', 'abgebrochen') and due_at < now()),
      'erledigt_im_zeitraum', (select count(*) from public.tasks where status = 'erledigt' and completed_at >= v_from and completed_at < v_to),
      'neu_im_zeitraum', (select count(*) from public.tasks where created_at >= v_from and created_at < v_to),
      'minuten', (select coalesce(sum(minutes), 0) from public.task_time where worked_on between p_from and p_to),
      'nach_status', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb)
                        from (select status, count(*) n from public.tasks group by status) x)),

    'kommunikation', jsonb_build_object(
      'nachrichten', (select count(*) from public.messages where deleted_at is null and created_at >= v_from and created_at < v_to),
      'chats_aktiv', (select count(distinct conversation_id) from public.messages where deleted_at is null and created_at >= v_from and created_at < v_to)),

    'ki', jsonb_build_object(
      'anfragen_server', (select count(*) from public.ai_usage where created_at >= v_from and created_at < v_to),
      'anfragen_geraet', (select count(*) from public.audit_log where action = 'ai.device_answer' and occurred_at >= v_from and occurred_at < v_to),
      'aktionen', (select count(*) from public.ai_actions where status = 'ausgefuehrt' and created_at >= v_from and created_at < v_to)),

    'verlauf', v_months,
    'ich', public.stats_person(auth.uid(), v_from, v_to));

  if v_people then
    v_out := v_out || jsonb_build_object('personen', (
      select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', trim(p.first_name || ' ' || p.last_name),
                                                   'nummer', p.member_number) || public.stats_person(p.id, v_from, v_to)
                                order by p.last_name, p.first_name), '[]'::jsonb)
        from public.profiles p where p.status = 'active' and not p.hidden_from_member_list));
  end if;
  return v_out;
end;
$$;
revoke all on function public.stats_overview(date, date) from public, anon;
grant execute on function public.stats_overview(date, date) to authenticated;

create or replace function public.health_check() returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('ok', true, 'db_time', now(), 'schema_version', '20261216000022');
$$;
