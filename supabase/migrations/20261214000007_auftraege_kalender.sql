-- AK Technik Center – Phase 3: Aufträge, Veranstaltungen und Kalender (Konzept §8, §15)
-- Grundsatz wie zuvor: Lesen über RLS, Ändern nur über geprüfte Funktionen mit Protokoll.

-- ===============================================================
-- Neue Rechte
-- ===============================================================
insert into public.permissions (key, label, category, description, phase, sort) values
  ('orders.view',   'Aufträge ansehen',  'Aufträge', 'Alle Aufträge sehen (eigene Aufträge sieht man immer)', 3, 190),
  ('calendar.view', 'Kalender ansehen',  'Kalender', 'Die drei zentralen Kalender ansehen', 3, 250),
  ('calendar.edit', 'Termine verwalten', 'Kalender', 'Termine anlegen, ändern und löschen', 3, 260);

insert into public.role_permissions (role_id, permission_key)
select r.id, p.key from public.roles r, public.permissions p
where (r.key = 'admin' and p.key in ('orders.view', 'calendar.view', 'calendar.edit'))
   or (r.key = 'mitarbeiter' and p.key in ('orders.view', 'calendar.view', 'calendar.edit'))
   or (r.key = 'mitglied' and p.key in ('orders.view', 'calendar.view'))
   or (r.key = 'besucher' and p.key in ('calendar.view'));

-- ===============================================================
-- Aufträge
-- ===============================================================
create table public.order_types (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique check (length(name) between 2 and 60),
  sort       int not null default 100,
  created_at timestamptz not null default now()
);
insert into public.order_types (name, sort) values
  ('Konzert', 10), ('Theater', 20), ('Schulfest', 30), ('Elternabend', 40), ('Sportveranstaltung', 50),
  ('Vortrag / Präsentation', 60), ('Gottesdienst / Feier', 70), ('Probe', 80), ('Sonstiges', 90);

create sequence public.order_number_seq start 1;

create table public.orders (
  id              uuid primary key default gen_random_uuid(),
  order_number    text not null unique default ('A-' || lpad(nextval('public.order_number_seq')::text, 5, '0')),
  title           text not null check (length(title) between 2 and 120),
  type_id         uuid references public.order_types(id) on delete set null,
  status          text not null default 'neu' check (status in
                  ('neu', 'offen', 'planung', 'freigegeben', 'in_bearbeitung', 'aufbau', 'laeuft', 'abbau',
                   'abgeschlossen', 'abgebrochen', 'pausiert')),
  priority        text not null default 'mittel' check (priority in ('niedrig', 'mittel', 'hoch', 'dringend')),
  description     text not null default '' check (length(description) <= 4000),
  location        text check (length(location) <= 120),
  client          text check (length(client) <= 120),           -- Auftraggeber
  lead_id         uuid references public.profiles(id) on delete set null,
  starts_at       timestamptz not null,
  ends_at         timestamptz not null,
  setup_from      timestamptz,                                    -- Aufbau ab
  teardown_until  timestamptz,                                    -- Abbau bis
  requirements    text not null default '' check (length(requirements) <= 4000),  -- technische Anforderungen
  setup_plan      text not null default '' check (length(setup_plan) <= 4000),    -- Aufbauplan
  report          text not null default '' check (length(report) <= 8000),       -- Abschlussbericht
  problems        text not null default '' check (length(problems) <= 4000),     -- aufgetretene Probleme
  closed_at       timestamptz,
  created_by      uuid references public.profiles(id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (ends_at > starts_at),
  check (setup_from is null or setup_from <= starts_at),
  check (teardown_until is null or teardown_until >= ends_at)
);
create index orders_time_idx on public.orders (starts_at);
create index orders_status_idx on public.orders (status);
create trigger orders_touch before update on public.orders for each row execute function public.touch_updated_at();

create table public.order_members (
  order_id   uuid not null references public.orders(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  task       text check (length(task) <= 80),          -- z. B. Ton, Licht, Bühne
  hours      numeric(5, 2) check (hours >= 0),         -- Arbeitszeit (Abschluss)
  primary key (order_id, user_id)
);

create table public.order_checklist (
  id        uuid primary key default gen_random_uuid(),
  order_id  uuid not null references public.orders(id) on delete cascade,
  text      text not null check (length(text) between 1 and 200),
  done      boolean not null default false,
  done_by   uuid references public.profiles(id),
  done_at   timestamptz,
  sort      int not null default 100,
  created_at timestamptz not null default now()
);
create index order_checklist_order_idx on public.order_checklist (order_id, sort);

create table public.order_history (
  id          bigint generated always as identity primary key,
  order_id    uuid not null references public.orders(id) on delete cascade,
  occurred_at timestamptz not null default now(),
  actor_id    uuid references public.profiles(id),
  kind        text not null,
  data        jsonb not null default '{}'::jsonb
);
create index order_history_order_idx on public.order_history (order_id, occurred_at desc);

-- Reservierungen gehören optional zu einem Auftrag
alter table public.reservations add column order_id uuid references public.orders(id) on delete cascade;
create index reservations_order_idx on public.reservations (order_id);

-- ===============================================================
-- Kalender
-- ===============================================================
create table public.calendars (
  key   text primary key,
  name  text not null,
  color text not null,
  sort  int not null
);
insert into public.calendars (key, name, color, sort) values
  ('ak', 'AK-Technik-Kalender', '#22d3ee', 1),
  ('veranstaltungen', 'Veranstaltungskalender', '#818cf8', 2),
  ('schuljahr', 'Schuljahreskalender', '#fbbf24', 3);

create table public.events (
  id           uuid primary key default gen_random_uuid(),
  calendar_key text not null references public.calendars(key),
  title        text not null check (length(title) between 1 and 120),
  kind         text not null default 'eigener' check (kind in
               ('schulveranstaltung', 'auftrag', 'besprechung', 'probe', 'aufbau', 'abbau', 'wartung', 'inventur', 'ferien', 'eigener')),
  description  text not null default '' check (length(description) <= 4000),
  location     text check (length(location) <= 120),
  starts_at    timestamptz not null,
  ends_at      timestamptz not null,
  all_day      boolean not null default false,
  order_id     uuid references public.orders(id) on delete cascade,   -- automatisch aus Auftrag
  cancelled    boolean not null default false,
  created_by   uuid references public.profiles(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (ends_at >= starts_at)
);
create index events_time_idx on public.events (starts_at, ends_at);
create index events_order_idx on public.events (order_id);
create trigger events_touch before update on public.events for each row execute function public.touch_updated_at();

create table public.event_attendees (
  event_id  uuid not null references public.events(id) on delete cascade,
  user_id   uuid not null references public.profiles(id) on delete cascade,
  response  text not null default 'offen' check (response in ('offen', 'zugesagt', 'abgesagt')),
  responded_at timestamptz,
  primary key (event_id, user_id)
);

-- ===============================================================
-- Hilfsfunktionen
-- ===============================================================

create function public.is_order_member(p_order uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.orders o where o.id = p_order and o.lead_id = auth.uid())
      or exists (select 1 from public.order_members m where m.order_id = p_order and m.user_id = auth.uid());
$$;

create function public.can_see_order(p_order uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select public.has_permission('orders.view') or public.is_order_member(p_order); $$;

create function public.assert_order_edit() returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.has_permission('orders.edit') then
    raise exception 'Keine Berechtigung (orders.edit)' using errcode = '42501';
  end if;
end;
$$;

create function public.log_order(p_order uuid, p_kind text, p_data jsonb) returns void
language sql security definer set search_path = ''
as $$
  insert into public.order_history (order_id, actor_id, kind, data) values (p_order, auth.uid(), p_kind, coalesce(p_data, '{}'::jsonb));
  insert into public.audit_log (actor_id, actor_type, action, entity_type, entity_id, after_data)
  values (auth.uid(), case when auth.uid() is null then 'system' else 'user' end, 'order.' || p_kind, 'order', p_order::text, p_data);
$$;

-- Gesamtzeitraum eines Auftrags (Aufbau bis Abbau)
create function public.order_period(o public.orders) returns tstzrange
language sql immutable set search_path = ''
as $$ select tstzrange(coalesce(o.setup_from, o.starts_at), coalesce(o.teardown_until, o.ends_at), '[)'); $$;

-- Kalendereinträge eines Auftrags neu erzeugen (Veranstaltung + Aufbau/Abbau)
create function public.sync_order_events(p_order uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare o public.orders; v_cancel boolean;
begin
  select * into o from public.orders where id = p_order;
  if not found then return; end if;
  delete from public.events where order_id = p_order;
  v_cancel := o.status = 'abgebrochen';
  insert into public.events (calendar_key, title, kind, description, location, starts_at, ends_at, order_id, cancelled, created_by)
  values ('veranstaltungen', o.title, 'auftrag', o.description, o.location, o.starts_at, o.ends_at, o.id, v_cancel, o.created_by);
  if o.setup_from is not null and o.setup_from < o.starts_at then
    insert into public.events (calendar_key, title, kind, location, starts_at, ends_at, order_id, cancelled, created_by)
    values ('ak', 'Aufbau: ' || o.title, 'aufbau', o.location, o.setup_from, o.starts_at, o.id, v_cancel, o.created_by);
  end if;
  if o.teardown_until is not null and o.teardown_until > o.ends_at then
    insert into public.events (calendar_key, title, kind, location, starts_at, ends_at, order_id, cancelled, created_by)
    values ('ak', 'Abbau: ' || o.title, 'abbau', o.location, o.ends_at, o.teardown_until, o.id, v_cancel, o.created_by);
  end if;
end;
$$;

-- Reservierungen eines Auftrags an dessen (neuen) Zeitraum anpassen; Konflikte verhindern.
create function public.sync_order_reservations(p_order uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare o public.orders; r record; v_used int; v_qty int; v_name text; v_period tstzrange;
begin
  select * into o from public.orders where id = p_order;
  v_period := public.order_period(o);
  for r in select * from public.reservations where order_id = p_order and cancelled_at is null loop
    if o.status = 'abgebrochen' then
      update public.reservations set cancelled_at = now() where id = r.id;
      continue;
    end if;
    select coalesce(sum(quantity), 0) into v_used from public.reservations
     where item_id = r.item_id and cancelled_at is null and id <> r.id and period && v_period;
    select quantity, name into v_qty, v_name from public.items where id = r.item_id;
    if v_used + r.quantity > v_qty then
      raise exception 'Konflikt: „%“ ist im neuen Zeitraum bereits anderweitig reserviert', v_name;
    end if;
    update public.reservations set period = v_period, purpose = o.title where id = r.id;
  end loop;
end;
$$;

-- ===============================================================
-- Aufträge anlegen und bearbeiten
-- ===============================================================

create function public.save_order(p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_before public.orders;
begin
  if p_id is null then
    if not public.has_permission('orders.create') then
      raise exception 'Keine Berechtigung (orders.create)' using errcode = '42501';
    end if;
    insert into public.orders (title, type_id, priority, description, location, client, lead_id, starts_at, ends_at,
                               setup_from, teardown_until, requirements, setup_plan, created_by)
    values (trim(p->>'title'), nullif(p->>'type_id', '')::uuid, coalesce(nullif(p->>'priority', ''), 'mittel'),
            coalesce(p->>'description', ''), nullif(trim(p->>'location'), ''), nullif(trim(p->>'client'), ''),
            nullif(p->>'lead_id', '')::uuid, (p->>'starts_at')::timestamptz, (p->>'ends_at')::timestamptz,
            nullif(p->>'setup_from', '')::timestamptz, nullif(p->>'teardown_until', '')::timestamptz,
            coalesce(p->>'requirements', ''), coalesce(p->>'setup_plan', ''), auth.uid())
    returning id into v_id;
    perform public.log_order(v_id, 'created', jsonb_build_object('titel', trim(p->>'title')));
  else
    perform public.assert_order_edit();
    select * into v_before from public.orders where id = p_id for update;
    if not found then raise exception 'Auftrag nicht gefunden'; end if;
    update public.orders set
      title = trim(p->>'title'), type_id = nullif(p->>'type_id', '')::uuid,
      priority = coalesce(nullif(p->>'priority', ''), priority), description = coalesce(p->>'description', ''),
      location = nullif(trim(p->>'location'), ''), client = nullif(trim(p->>'client'), ''),
      lead_id = nullif(p->>'lead_id', '')::uuid,
      starts_at = (p->>'starts_at')::timestamptz, ends_at = (p->>'ends_at')::timestamptz,
      setup_from = nullif(p->>'setup_from', '')::timestamptz, teardown_until = nullif(p->>'teardown_until', '')::timestamptz,
      requirements = coalesce(p->>'requirements', ''), setup_plan = coalesce(p->>'setup_plan', '')
    where id = p_id;
    v_id := p_id;
    perform public.log_order(v_id, 'updated', jsonb_build_object(
      'zeit_geaendert', v_before.starts_at <> (p->>'starts_at')::timestamptz or v_before.ends_at <> (p->>'ends_at')::timestamptz));
  end if;
  perform public.sync_order_reservations(v_id);
  perform public.sync_order_events(v_id);
  return v_id;
end;
$$;

create function public.set_order_status(p_order uuid, p_status text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_old text;
begin
  perform public.assert_order_edit();
  select status into v_old from public.orders where id = p_order for update;
  if not found then raise exception 'Auftrag nicht gefunden'; end if;
  update public.orders set status = p_status,
         closed_at = case when p_status in ('abgeschlossen', 'abgebrochen') then coalesce(closed_at, now()) else null end
   where id = p_order;
  perform public.log_order(p_order, 'status', jsonb_build_object('von', v_old, 'nach', p_status));
  perform public.sync_order_reservations(p_order);
  perform public.sync_order_events(p_order);
end;
$$;

create function public.set_order_member(p_order uuid, p_user uuid, p_task text, p_remove boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.assert_order_edit();
  if p_remove then
    delete from public.order_members where order_id = p_order and user_id = p_user;
  else
    if not exists (select 1 from public.profiles where id = p_user and status = 'active') then
      raise exception 'Nur aktive Mitglieder können eingeteilt werden';
    end if;
    insert into public.order_members (order_id, user_id, task) values (p_order, p_user, nullif(trim(p_task), ''))
    on conflict (order_id, user_id) do update set task = excluded.task;
  end if;
  perform public.log_order(p_order, case when p_remove then 'member_removed' else 'member_added' end,
                           jsonb_build_object('person', p_user, 'aufgabe', nullif(trim(p_task), '')));
end;
$$;

-- Gerät für den Auftrag reservieren (Zeitraum = Aufbau bis Abbau).
create function public.reserve_for_order(p_order uuid, p_item uuid, p_quantity int) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare o public.orders; v_item public.items; v_used int; v_res uuid; v_period tstzrange;
begin
  perform public.assert_order_edit();
  select * into o from public.orders where id = p_order;
  if not found then raise exception 'Auftrag nicht gefunden'; end if;
  if o.status in ('abgeschlossen', 'abgebrochen') then raise exception 'Der Auftrag ist bereits beendet'; end if;
  select * into v_item from public.items where id = p_item for update;
  if not found then raise exception 'Gerät nicht gefunden'; end if;
  if v_item.archived_at is not null then raise exception 'Archivierte Geräte können nicht reserviert werden'; end if;
  v_period := public.order_period(o);
  select coalesce(sum(quantity), 0) into v_used from public.reservations
   where item_id = p_item and cancelled_at is null and period && v_period;
  if v_used + coalesce(p_quantity, 1) > v_item.quantity then
    raise exception 'Konflikt: „%“ ist in diesem Zeitraum bereits reserviert (frei: %)', v_item.name, greatest(v_item.quantity - v_used, 0);
  end if;
  insert into public.reservations (item_id, period, purpose, quantity, order_id, created_by)
  values (p_item, v_period, o.title, coalesce(p_quantity, 1), p_order, auth.uid())
  returning id into v_res;
  perform public.log_item(p_item, 'reservation', jsonb_build_object('reservierung', v_res, 'von', lower(v_period), 'bis', upper(v_period),
                                                                 'zweck', o.title, 'menge', coalesce(p_quantity, 1), 'auftrag', p_order));
  perform public.log_order(p_order, 'item_reserved', jsonb_build_object('geraet', v_item.name, 'menge', coalesce(p_quantity, 1)));
  return v_res;
end;
$$;

create function public.release_order_item(p_res uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare r public.reservations; v_name text;
begin
  perform public.assert_order_edit();
  update public.reservations set cancelled_at = now() where id = p_res and order_id is not null and cancelled_at is null returning * into r;
  if not found then raise exception 'Reservierung nicht gefunden'; end if;
  select name into v_name from public.items where id = r.item_id;
  perform public.log_item(r.item_id, 'reservation_cancelled', jsonb_build_object('reservierung', p_res));
  perform public.log_order(r.order_id, 'item_released', jsonb_build_object('geraet', v_name));
end;
$$;

-- Checkliste: Bearbeiter oder Teammitglieder dürfen abhaken.
create function public.checklist_add(p_order uuid, p_text text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if not (public.has_permission('orders.edit') or public.is_order_member(p_order)) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  insert into public.order_checklist (order_id, text, sort)
  values (p_order, trim(p_text), coalesce((select max(sort) + 10 from public.order_checklist where order_id = p_order), 10))
  returning id into v_id;
  perform public.log_order(p_order, 'checklist_added', jsonb_build_object('punkt', trim(p_text)));
  return v_id;
end;
$$;

create function public.checklist_toggle(p_id uuid, p_done boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare c public.order_checklist;
begin
  select * into c from public.order_checklist where id = p_id;
  if not found then raise exception 'Punkt nicht gefunden'; end if;
  if not (public.has_permission('orders.edit') or public.is_order_member(c.order_id)) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  update public.order_checklist set done = p_done, done_by = case when p_done then auth.uid() end,
         done_at = case when p_done then now() end where id = p_id;
  perform public.log_order(c.order_id, case when p_done then 'checklist_done' else 'checklist_reopened' end, jsonb_build_object('punkt', c.text));
end;
$$;

create function public.checklist_remove(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare c public.order_checklist;
begin
  perform public.assert_order_edit();
  delete from public.order_checklist where id = p_id returning * into c;
  if not found then raise exception 'Punkt nicht gefunden'; end if;
  perform public.log_order(c.order_id, 'checklist_removed', jsonb_build_object('punkt', c.text));
end;
$$;

-- Abschluss: Bericht, Probleme, Arbeitszeiten
create function public.save_order_report(p_order uuid, p_report text, p_problems text, p_hours jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare k text;
begin
  perform public.assert_order_edit();
  update public.orders set report = coalesce(p_report, ''), problems = coalesce(p_problems, '') where id = p_order;
  if not found then raise exception 'Auftrag nicht gefunden'; end if;
  for k in select jsonb_object_keys(coalesce(p_hours, '{}'::jsonb)) loop
    update public.order_members set hours = nullif(p_hours->>k, '')::numeric where order_id = p_order and user_id = k::uuid;
  end loop;
  perform public.log_order(p_order, 'report', jsonb_build_object('bericht', length(coalesce(p_report, '')) > 0));
end;
$$;

-- Auftrag duplizieren (ohne Reservierungen und Abschlussdaten)
create function public.duplicate_order(p_order uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare o public.orders; v_id uuid;
begin
  if not public.has_permission('orders.create') then
    raise exception 'Keine Berechtigung (orders.create)' using errcode = '42501';
  end if;
  select * into o from public.orders where id = p_order;
  if not found then raise exception 'Auftrag nicht gefunden'; end if;
  insert into public.orders (title, type_id, priority, description, location, client, lead_id, starts_at, ends_at,
                             setup_from, teardown_until, requirements, setup_plan, created_by)
  values (left('Kopie: ' || o.title, 120), o.type_id, o.priority, o.description, o.location, o.client, o.lead_id,
          o.starts_at, o.ends_at, o.setup_from, o.teardown_until, o.requirements, o.setup_plan, auth.uid())
  returning id into v_id;
  insert into public.order_members (order_id, user_id, task) select v_id, user_id, task from public.order_members where order_id = p_order;
  insert into public.order_checklist (order_id, text, sort) select v_id, text, sort from public.order_checklist where order_id = p_order;
  perform public.log_order(v_id, 'created', jsonb_build_object('kopie_von', o.order_number));
  perform public.sync_order_events(v_id);
  return v_id;
end;
$$;

create function public.save_order_type(p_name text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  perform public.assert_order_edit();
  insert into public.order_types (name) values (trim(p_name)) returning id into v_id;
  perform public.write_audit('order.type_created', 'order_type', v_id::text, null, jsonb_build_object('name', trim(p_name)));
  return v_id;
end;
$$;

-- Konflikte eines Auftrags (Konzept §8.4, §15.5)
create function public.order_conflicts(p_order uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare o public.orders; v_period tstzrange; v_out jsonb := '[]'::jsonb;
begin
  if not public.can_see_order(p_order) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  select * into o from public.orders where id = p_order;
  if not found then return v_out; end if;
  v_period := public.order_period(o);

  -- Personen, die gleichzeitig bei einem anderen Auftrag eingeplant sind
  select v_out || coalesce(jsonb_agg(jsonb_build_object('art', 'person',
           'text', trim(p.first_name || ' ' || p.last_name) || ' ist gleichzeitig bei „' || x.title || '“ (' || x.order_number || ') eingeplant.',
           'auftrag', x.id)), '[]'::jsonb)
    into v_out
    from (select distinct u.user_id, other.id, other.title, other.order_number
            from (select lead_id as user_id from public.orders where id = p_order and lead_id is not null
                  union select user_id from public.order_members where order_id = p_order) u
            join public.orders other on other.id <> p_order
                 and other.status not in ('abgeschlossen', 'abgebrochen')
                 and public.order_period(other) && v_period
                 and (other.lead_id = u.user_id or exists (select 1 from public.order_members m where m.order_id = other.id and m.user_id = u.user_id))) x
    join public.profiles p on p.id = x.user_id;

  -- Gleicher Ort zur gleichen Zeit
  if o.location is not null then
    select v_out || coalesce(jsonb_agg(jsonb_build_object('art', 'ort',
             'text', 'Der Ort „' || o.location || '“ ist gleichzeitig für „' || other.title || '“ (' || other.order_number || ') belegt.',
             'auftrag', other.id)), '[]'::jsonb)
      into v_out
      from public.orders other
     where other.id <> p_order and other.status not in ('abgeschlossen', 'abgebrochen')
       and lower(other.location) = lower(o.location) and public.order_period(other) && v_period;
  end if;

  -- Reservierte Geräte, die defekt, vermisst oder noch ausgeliehen sind
  select v_out || coalesce(jsonb_agg(jsonb_build_object('art', 'geraet',
           'text', case when i.condition in ('defekt', 'in_reparatur', 'vermisst', 'ausgemustert', 'beschaedigt')
                        then '„' || i.name || '“ ist im Zustand „' || i.condition || '“.'
                        else '„' || i.name || '“ ist derzeit noch ausgeliehen.' end,
           'geraet', i.id)), '[]'::jsonb)
    into v_out
    from public.reservations r join public.items i on i.id = r.item_id
   where r.order_id = p_order and r.cancelled_at is null
     and (i.condition in ('defekt', 'in_reparatur', 'vermisst', 'ausgemustert', 'beschaedigt')
          or exists (select 1 from public.loans l where l.item_id = i.id and l.returned_at is null));
  return v_out;
end;
$$;

-- ===============================================================
-- Kalender: Termine
-- ===============================================================

create function public.save_event(p_id uuid, p jsonb, p_attendees uuid[]) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_ev public.events;
begin
  if not public.has_permission('calendar.edit') then
    raise exception 'Keine Berechtigung (calendar.edit)' using errcode = '42501';
  end if;
  if p_id is not null then
    select * into v_ev from public.events where id = p_id for update;
    if not found then raise exception 'Termin nicht gefunden'; end if;
    if v_ev.order_id is not null then raise exception 'Dieser Termin gehört zu einem Auftrag und wird dort geändert'; end if;
    update public.events set calendar_key = p->>'calendar_key', title = trim(p->>'title'),
           kind = coalesce(nullif(p->>'kind', ''), 'eigener'), description = coalesce(p->>'description', ''),
           location = nullif(trim(p->>'location'), ''), starts_at = (p->>'starts_at')::timestamptz,
           ends_at = (p->>'ends_at')::timestamptz, all_day = coalesce((p->>'all_day')::boolean, false)
     where id = p_id;
    v_id := p_id;
  else
    insert into public.events (calendar_key, title, kind, description, location, starts_at, ends_at, all_day, created_by)
    values (p->>'calendar_key', trim(p->>'title'), coalesce(nullif(p->>'kind', ''), 'eigener'), coalesce(p->>'description', ''),
            nullif(trim(p->>'location'), ''), (p->>'starts_at')::timestamptz, (p->>'ends_at')::timestamptz,
            coalesce((p->>'all_day')::boolean, false), auth.uid())
    returning id into v_id;
  end if;
  -- Teilnehmende: neue hinzufügen (Antwort offen), entfernte löschen, bestehende Antworten behalten
  delete from public.event_attendees where event_id = v_id and not (user_id = any(coalesce(p_attendees, '{}')));
  insert into public.event_attendees (event_id, user_id)
  select v_id, u from unnest(coalesce(p_attendees, '{}')) u
   where exists (select 1 from public.profiles where id = u and status = 'active')
  on conflict do nothing;
  perform public.write_audit(case when p_id is null then 'event.create' else 'event.update' end, 'event', v_id::text, null,
                             jsonb_build_object('titel', trim(p->>'title'), 'kalender', p->>'calendar_key'));
  return v_id;
end;
$$;

create function public.delete_event(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare v public.events;
begin
  if not public.has_permission('calendar.edit') then
    raise exception 'Keine Berechtigung (calendar.edit)' using errcode = '42501';
  end if;
  select * into v from public.events where id = p_id;
  if not found then raise exception 'Termin nicht gefunden'; end if;
  if v.order_id is not null then raise exception 'Dieser Termin gehört zu einem Auftrag'; end if;
  delete from public.events where id = p_id;
  perform public.write_audit('event.delete', 'event', p_id::text, jsonb_build_object('titel', v.title), null);
end;
$$;

create function public.respond_event(p_event uuid, p_response text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_response not in ('zugesagt', 'abgesagt') then raise exception 'Ungültige Antwort'; end if;
  update public.event_attendees set response = p_response, responded_at = now()
   where event_id = p_event and user_id = auth.uid();
  if not found then raise exception 'Du bist zu diesem Termin nicht eingeladen'; end if;
  perform public.write_audit('event.response', 'event', p_event::text, null, jsonb_build_object('antwort', p_response));
end;
$$;

-- Aktive Mitglieder für Auswahllisten (Team, Teilnehmende); ohne weitere persönliche Daten.
create function public.active_members() returns table (id uuid, name text)
language sql stable security definer set search_path = ''
as $$
  select p.id, trim(p.first_name || ' ' || p.last_name) from public.profiles p
   where (public.has_permission('orders.edit') or public.has_permission('calendar.edit') or public.has_permission('orders.view'))
     and p.status = 'active' and not p.hidden_from_member_list
  union
  -- Der Owner kann sich selbst einplanen
  select p.id, trim(p.first_name || ' ' || p.last_name) from public.profiles p where p.id = auth.uid() and p.is_owner
  order by 2;
$$;

-- ===============================================================
-- Row Level Security
-- ===============================================================
alter table public.order_types enable row level security;
alter table public.orders enable row level security;
alter table public.order_members enable row level security;
alter table public.order_checklist enable row level security;
alter table public.order_history enable row level security;
alter table public.calendars enable row level security;
alter table public.events enable row level security;
alter table public.event_attendees enable row level security;

revoke all on public.order_types, public.orders, public.order_members, public.order_checklist, public.order_history,
  public.calendars, public.events, public.event_attendees from anon;
revoke insert, update, delete, truncate on public.order_types, public.orders, public.order_members, public.order_checklist,
  public.order_history, public.calendars, public.events, public.event_attendees from authenticated;
grant select on public.order_types, public.orders, public.order_members, public.order_checklist, public.order_history,
  public.calendars, public.events, public.event_attendees to authenticated;

create policy "Auftragsarten lesen" on public.order_types for select to authenticated using (true);
create policy "Aufträge lesen" on public.orders for select to authenticated using (public.can_see_order(id));
create policy "Team lesen" on public.order_members for select to authenticated using (public.can_see_order(order_id));
create policy "Checkliste lesen" on public.order_checklist for select to authenticated using (public.can_see_order(order_id));
create policy "Auftragsverlauf lesen" on public.order_history for select to authenticated using (public.can_see_order(order_id));
create policy "Kalender lesen" on public.calendars for select to authenticated using (true);
create policy "Termine lesen" on public.events for select to authenticated
  using (public.has_permission('calendar.view') or exists (select 1 from public.event_attendees a where a.event_id = events.id and a.user_id = (select auth.uid())));
create policy "Teilnehmende lesen" on public.event_attendees for select to authenticated
  using (user_id = (select auth.uid()) or public.has_permission('calendar.view'));

-- Reservierungen eines Auftrags dürfen auch Auftragsbeteiligte sehen
create policy "Auftragsreservierungen lesen" on public.reservations for select to authenticated
  using (order_id is not null and public.can_see_order(order_id));

do $$
declare f text;
begin
  foreach f in array array[
    'public.is_order_member(uuid)', 'public.can_see_order(uuid)', 'public.order_period(public.orders)',
    'public.save_order(uuid, jsonb)', 'public.set_order_status(uuid, text)', 'public.set_order_member(uuid, uuid, text, boolean)',
    'public.reserve_for_order(uuid, uuid, int)', 'public.release_order_item(uuid)', 'public.checklist_add(uuid, text)',
    'public.checklist_toggle(uuid, boolean)', 'public.checklist_remove(uuid)', 'public.save_order_report(uuid, text, text, jsonb)',
    'public.duplicate_order(uuid)', 'public.save_order_type(text)', 'public.order_conflicts(uuid)',
    'public.save_event(uuid, jsonb, uuid[])', 'public.delete_event(uuid)', 'public.respond_event(uuid, text)', 'public.active_members()']
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public.assert_order_edit()', 'public.log_order(uuid, text, jsonb)',
                           'public.sync_order_events(uuid)', 'public.sync_order_reservations(uuid)']
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

create or replace function public.health_check()
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('ok', true, 'db_time', now(), 'schema_version', '20261214000007');
$$;
