-- Anwesenheit & Stunden: Beim Abschluss eines Auftrags bekommen alle Eingeteilten
-- (und die Leitung) automatisch die Auftragszeit (Aufbau bis Abbau) gutgeschrieben.
-- Leitung/Bearbeiter können im Abschlussbericht korrigieren. Rangliste für alle aktiven Mitglieder.

alter table public.order_members add column hours_auto boolean not null default false;

-- Auftragsdauer in Stunden (Aufbau bis Abbau), auf Viertelstunden gerundet, höchstens 24.
create function public.order_default_hours(o public.orders) returns numeric
language sql immutable set search_path = ''
as $$
  select least(round(extract(epoch from (coalesce(o.teardown_until, o.ends_at) - coalesce(o.setup_from, o.starts_at))) / 900.0) / 4.0, 24)::numeric(5, 2);
$$;

create function public.trg_order_hours() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_h numeric;
begin
  if new.status = 'abgeschlossen' and old.status is distinct from 'abgeschlossen' then
    v_h := public.order_default_hours(new);
    -- Leitung zählt als dabei
    if new.lead_id is not null and exists (select 1 from public.profiles where id = new.lead_id and (status = 'active' or is_owner)) then
      insert into public.order_members (order_id, user_id, task) values (new.id, new.lead_id, 'Leitung')
      on conflict (order_id, user_id) do nothing;
    end if;
    update public.order_members set hours = v_h, hours_auto = true where order_id = new.id and hours is null;
  end if;
  return new;
end;
$$;
create trigger order_hours_on_close after update of status on public.orders
for each row execute function public.trg_order_hours();

-- Abschlussbericht: von Hand eingetragene Stunden sind nicht mehr „automatisch“.
create or replace function public.save_order_report(p_order uuid, p_report text, p_problems text, p_hours jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare k text; v numeric;
begin
  perform public.assert_order_edit();
  update public.orders set report = coalesce(p_report, ''), problems = coalesce(p_problems, '') where id = p_order;
  if not found then raise exception 'Auftrag nicht gefunden'; end if;
  for k in select jsonb_object_keys(coalesce(p_hours, '{}'::jsonb)) loop
    v := nullif(p_hours->>k, '')::numeric;
    if v is not null and (v < 0 or v > 24) then raise exception 'Stunden bitte zwischen 0 und 24 angeben'; end if;
    update public.order_members set hours = v, hours_auto = false
     where order_id = p_order and user_id = k::uuid and hours is distinct from v;
  end loop;
  perform public.log_order(p_order, 'report', jsonb_build_object('bericht', length(coalesce(p_report, '')) > 0));
end;
$$;

-- Wer darf die Rangliste sehen? Alle aktiven Mitglieder (und der Owner).
create function public.assert_active_member() returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and (status = 'active' or is_owner)) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
end;
$$;

-- Rangliste: Stunden aus abgeschlossenen Aufträgen + erfasste Aufgabenzeit im Zeitraum.
-- Unsichtbare (aus der Mitgliederliste ausgeblendete) Personen und der Owner erscheinen
-- nur für Admins und für sich selbst.
create function public.hours_ranking(p_from date, p_to date)
returns table (user_id uuid, name text, auftraege int, stunden_auftraege numeric, stunden_aufgaben numeric, gesamt numeric, platz int)
language plpgsql stable security definer set search_path = ''
as $$
declare v_admin boolean := public.viewer_is_admin();
begin
  perform public.assert_active_member();
  return query
  with o as (
    select m.user_id u, count(*)::int n, coalesce(sum(m.hours), 0) h
      from public.order_members m join public.orders x on x.id = m.order_id
     where x.status = 'abgeschlossen'
       and (x.ends_at at time zone 'Europe/Berlin')::date between p_from and p_to
     group by m.user_id
  ), t as (
    select tt.user_id u, round(sum(tt.minutes) / 60.0, 2) h
      from public.task_time tt where tt.worked_on between p_from and p_to and tt.user_id is not null
     group by tt.user_id
  ), r as (
    select p.id, trim(p.first_name || ' ' || p.last_name) nm, coalesce(o.n, 0) n,
           coalesce(o.h, 0)::numeric(8, 2) ha, coalesce(t.h, 0)::numeric(8, 2) ht
      from public.profiles p
      left join o on o.u = p.id
      left join t on t.u = p.id
     where (p.status = 'active' or p.is_owner)
       and (o.u is not null or t.u is not null)
       and (p.id = auth.uid() or v_admin or (not p.hidden_from_member_list and not p.is_owner))
  )
  select r.id, r.nm, r.n, r.ha, r.ht, (r.ha + r.ht)::numeric(8, 2),
         (rank() over (order by (r.ha + r.ht) desc))::int
    from r order by 6 desc, 2;
end;
$$;

-- Einzelnachweis: Aufträge mit Stunden einer Person (eigene immer, fremde nur für Admins).
create function public.hours_detail(p_user uuid, p_from date, p_to date)
returns table (order_id uuid, order_number text, title text, ends_at timestamptz, task text, hours numeric, auto boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.assert_active_member();
  if p_user is distinct from auth.uid() and not public.viewer_is_admin() then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  return query
  select x.id, x.order_number, x.title, x.ends_at, m.task, coalesce(m.hours, 0), m.hours_auto
    from public.order_members m join public.orders x on x.id = m.order_id
   where m.user_id = p_user and x.status = 'abgeschlossen'
     and (x.ends_at at time zone 'Europe/Berlin')::date between p_from and p_to
   order by x.ends_at desc;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['public.hours_ranking(date, date)', 'public.hours_detail(uuid, date, date)',
                           'public.save_order_report(uuid, text, text, jsonb)']
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public.trg_order_hours()', 'public.assert_active_member()', 'public.order_default_hours(public.orders)']
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
