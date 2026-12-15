-- AK Technik Center – Phase 2: Inventar- und Lagerverwaltung (Konzept §7)
-- Wie in Phase 1: Tabellen nur lesbar (RLS, inventory.view); Änderungen nur über
-- geprüfte Funktionen (inventory.edit), die Verlauf und audit_log schreiben.

create extension if not exists btree_gist with schema extensions;

-- ===============================================================
-- Stammdaten
-- ===============================================================

create table public.item_categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique check (length(name) between 2 and 60),
  description text not null default '',
  sort        int not null default 100,
  created_at  timestamptz not null default now()
);

-- Lagerorte als Baum: Lager → Regal → Fach
create table public.locations (
  id          uuid primary key default gen_random_uuid(),
  parent_id   uuid references public.locations(id) on delete restrict,
  name        text not null check (length(name) between 1 and 60),
  kind        text not null default 'lager' check (kind in ('lager', 'regal', 'fach', 'sonstiges')),
  description text not null default '',
  created_at  timestamptz not null default now(),
  unique (parent_id, name)
);

insert into public.item_categories (name, sort) values
  ('Soundtechnik', 10), ('Lichttechnik', 20), ('Mischpulte', 30), ('Mikrofone', 40),
  ('Lautsprecher', 50), ('Kabel', 60), ('Adapter', 70), ('Stative', 80), ('Bühnentechnik', 90),
  ('Computer und Zubehör', 100), ('Werkzeuge', 110), ('Ersatzteile', 120);

-- ===============================================================
-- Geräte
-- ===============================================================

create sequence public.inventory_number_seq start 1;

create table public.items (
  id               uuid primary key default gen_random_uuid(),
  inventory_number text not null unique
                   default ('INV-' || lpad(nextval('public.inventory_number_seq')::text, 5, '0')),
  -- Zufällige Kennung für QR-Code/NFC-Tag: enthält keine Gerätedaten, nicht erratbar.
  tag_code         text not null unique default encode(extensions.gen_random_bytes(9), 'hex'),
  name             text not null check (length(name) between 1 and 120),
  category_id      uuid references public.item_categories(id) on delete set null,
  location_id      uuid references public.locations(id) on delete set null,
  manufacturer     text check (length(manufacturer) <= 80),
  model            text check (length(model) <= 80),
  serial_number    text check (length(serial_number) <= 80),
  purchase_date    date,
  purchase_price   numeric(10, 2) check (purchase_price >= 0),
  current_value    numeric(10, 2) check (current_value >= 0),
  condition        text not null default 'gut' check (condition in
                   ('neu', 'hervorragend', 'gut', 'gebraucht', 'beschaedigt', 'defekt', 'in_reparatur', 'ausgemustert', 'vermisst')),
  description      text not null default '' check (length(description) <= 4000),
  manual_url       text check (manual_url ~ '^https?://' and length(manual_url) <= 500),
  warranty_until   date,
  warranty_note    text check (length(warranty_note) <= 500),
  quantity         int not null default 1 check (quantity >= 0),   -- Stückzahl (z. B. Kabel)
  min_stock        int check (min_stock >= 0),                      -- Mindestbestand
  photo_path       text,                                            -- Pfad im Storage-Bucket
  archived_at      timestamptz,
  created_by       uuid references public.profiles(id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index items_category_idx on public.items (category_id);
create index items_location_idx on public.items (location_id);
create index items_condition_idx on public.items (condition);
create index items_search_idx on public.items using gin (
  to_tsvector('german', coalesce(name, '') || ' ' || coalesce(manufacturer, '') || ' ' || coalesce(model, '') || ' ' ||
              coalesce(serial_number, '') || ' ' || inventory_number));

create trigger items_touch before update on public.items
  for each row execute function public.touch_updated_at();

-- Verlauf je Gerät (für alle mit inventory.view sichtbar)
create table public.item_history (
  id          bigint generated always as identity primary key,
  item_id     uuid not null references public.items(id) on delete cascade,
  occurred_at timestamptz not null default now(),
  actor_id    uuid references public.profiles(id),
  kind        text not null,      -- created, updated, moved, condition, loan, return, reservation, reservation_cancelled, archived
  data        jsonb not null default '{}'::jsonb
);
create index item_history_item_idx on public.item_history (item_id, occurred_at desc);

-- Ausleihen
create table public.loans (
  id           uuid primary key default gen_random_uuid(),
  item_id      uuid not null references public.items(id) on delete cascade,
  borrower_id  uuid references public.profiles(id),
  borrower_name text check (length(borrower_name) <= 120),   -- für externe Ausleiher
  quantity     int not null default 1 check (quantity > 0),
  loaned_at    timestamptz not null default now(),
  due_at       date,
  returned_at  timestamptz,
  note         text check (length(note) <= 500),
  created_by   uuid references public.profiles(id),
  check (borrower_id is not null or borrower_name is not null)
);
create index loans_open_idx on public.loans (item_id) where returned_at is null;

-- Reservierungen (Phase 3 verknüpft sie mit Aufträgen)
create table public.reservations (
  id           uuid primary key default gen_random_uuid(),
  item_id      uuid not null references public.items(id) on delete cascade,
  period       tstzrange not null check (not isempty(period)),
  purpose      text not null check (length(purpose) between 1 and 200),
  reserved_for uuid references public.profiles(id),
  quantity     int not null default 1 check (quantity > 0),
  cancelled_at timestamptz,
  created_by   uuid references public.profiles(id),
  created_at   timestamptz not null default now()
);
-- Einzelgeräte dürfen sich nicht überlappend reserviert werden (Konfliktprüfung in der Datenbank).
-- Für Mengenartikel prüft reserve_item() die verfügbare Menge.
create index reservations_item_period_idx on public.reservations using gist (item_id, period) where cancelled_at is null;

-- ===============================================================
-- Hilfsfunktionen
-- ===============================================================

create function public.assert_inventory_edit() returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.has_permission('inventory.edit') then
    raise exception 'Keine Berechtigung (inventory.edit)' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.assert_inventory_edit() from public, anon, authenticated;

create function public.log_item(p_item uuid, p_kind text, p_data jsonb) returns void
language sql security definer set search_path = ''
as $$
  insert into public.item_history (item_id, actor_id, kind, data) values (p_item, auth.uid(), p_kind, coalesce(p_data, '{}'::jsonb));
  insert into public.audit_log (actor_id, actor_type, action, entity_type, entity_id, after_data)
  values (auth.uid(), case when auth.uid() is null then 'system' else 'user' end, 'inventory.' || p_kind, 'item', p_item::text, p_data);
$$;
revoke all on function public.log_item(uuid, text, jsonb) from public, anon, authenticated;

-- Felder, die beim Anlegen/Bearbeiten gesetzt werden dürfen (alles außer Kennungen und Zeitstempeln).
create function public.item_fields(p jsonb) returns jsonb
language sql immutable set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'name', p->>'name', 'category_id', p->>'category_id', 'location_id', p->>'location_id',
    'manufacturer', p->>'manufacturer', 'model', p->>'model', 'serial_number', p->>'serial_number',
    'purchase_date', p->>'purchase_date', 'purchase_price', p->>'purchase_price', 'current_value', p->>'current_value',
    'condition', p->>'condition', 'description', p->>'description', 'manual_url', p->>'manual_url',
    'warranty_until', p->>'warranty_until', 'warranty_note', p->>'warranty_note',
    'quantity', p->>'quantity', 'min_stock', p->>'min_stock'));
$$;

-- ===============================================================
-- Geräte anlegen und bearbeiten
-- ===============================================================

create function public.save_item(p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_before public.items;
begin
  perform public.assert_inventory_edit();
  if coalesce(trim(p->>'name'), '') = '' then raise exception 'Name fehlt'; end if;

  if p_id is null then
    insert into public.items (name, category_id, location_id, manufacturer, model, serial_number, purchase_date,
      purchase_price, current_value, condition, description, manual_url, warranty_until, warranty_note, quantity, min_stock, created_by)
    values (trim(p->>'name'), nullif(p->>'category_id', '')::uuid, nullif(p->>'location_id', '')::uuid,
      nullif(trim(p->>'manufacturer'), ''), nullif(trim(p->>'model'), ''), nullif(trim(p->>'serial_number'), ''),
      nullif(p->>'purchase_date', '')::date, nullif(p->>'purchase_price', '')::numeric, nullif(p->>'current_value', '')::numeric,
      coalesce(nullif(p->>'condition', ''), 'gut'), coalesce(p->>'description', ''), nullif(trim(p->>'manual_url'), ''),
      nullif(p->>'warranty_until', '')::date, nullif(trim(p->>'warranty_note'), ''),
      coalesce(nullif(p->>'quantity', '')::int, 1), nullif(p->>'min_stock', '')::int, auth.uid())
    returning id into v_id;
    perform public.log_item(v_id, 'created', public.item_fields(p));
  else
    select * into v_before from public.items where id = p_id for update;
    if not found then raise exception 'Gerät nicht gefunden'; end if;
    update public.items set
      name = trim(p->>'name'),
      category_id = nullif(p->>'category_id', '')::uuid,
      location_id = nullif(p->>'location_id', '')::uuid,
      manufacturer = nullif(trim(p->>'manufacturer'), ''),
      model = nullif(trim(p->>'model'), ''),
      serial_number = nullif(trim(p->>'serial_number'), ''),
      purchase_date = nullif(p->>'purchase_date', '')::date,
      purchase_price = nullif(p->>'purchase_price', '')::numeric,
      current_value = nullif(p->>'current_value', '')::numeric,
      condition = coalesce(nullif(p->>'condition', ''), condition),
      description = coalesce(p->>'description', ''),
      manual_url = nullif(trim(p->>'manual_url'), ''),
      warranty_until = nullif(p->>'warranty_until', '')::date,
      warranty_note = nullif(trim(p->>'warranty_note'), ''),
      quantity = coalesce(nullif(p->>'quantity', '')::int, quantity),
      min_stock = nullif(p->>'min_stock', '')::int
    where id = p_id;
    v_id := p_id;
    perform public.log_item(v_id, 'updated', jsonb_build_object('vorher', public.item_fields(to_jsonb(v_before)), 'nachher', public.item_fields(p)));
  end if;
  return v_id;
end;
$$;

create function public.set_item_photo(p_id uuid, p_path text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.assert_inventory_edit();
  if p_path is not null and p_path !~ ('^' || p_id::text || '/[A-Za-z0-9._-]+$') then
    raise exception 'Ungültiger Bildpfad';
  end if;
  update public.items set photo_path = p_path where id = p_id;
  if not found then raise exception 'Gerät nicht gefunden'; end if;
  perform public.log_item(p_id, 'photo', jsonb_build_object('photo', p_path is not null));
end;
$$;

create function public.move_item(p_id uuid, p_location uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_old uuid;
begin
  perform public.assert_inventory_edit();
  select location_id into v_old from public.items where id = p_id for update;
  if not found then raise exception 'Gerät nicht gefunden'; end if;
  update public.items set location_id = p_location where id = p_id;
  perform public.log_item(p_id, 'moved', jsonb_build_object('von', v_old, 'nach', p_location));
end;
$$;

create function public.set_item_condition(p_id uuid, p_condition text, p_note text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_old text;
begin
  perform public.assert_inventory_edit();
  select condition into v_old from public.items where id = p_id for update;
  if not found then raise exception 'Gerät nicht gefunden'; end if;
  update public.items set condition = p_condition where id = p_id;
  perform public.log_item(p_id, 'condition', jsonb_build_object('von', v_old, 'nach', p_condition, 'notiz', nullif(trim(p_note), '')));
end;
$$;

create function public.archive_item(p_id uuid, p_archive boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.assert_inventory_edit();
  if p_archive and exists (select 1 from public.loans where item_id = p_id and returned_at is null) then
    raise exception 'Das Gerät ist noch ausgeliehen';
  end if;
  update public.items set archived_at = case when p_archive then now() else null end where id = p_id;
  if not found then raise exception 'Gerät nicht gefunden'; end if;
  perform public.log_item(p_id, case when p_archive then 'archived' else 'restored' end, '{}'::jsonb);
end;
$$;

-- ===============================================================
-- Ausleihe und Reservierung
-- ===============================================================

-- Verfügbare Menge: Bestand minus offene Ausleihen.
create function public.item_available(p_id uuid) returns int
language sql stable security definer set search_path = ''
as $$
  select greatest(i.quantity - coalesce((select sum(l.quantity) from public.loans l where l.item_id = i.id and l.returned_at is null), 0), 0)::int
  from public.items i where i.id = p_id;
$$;

create function public.loan_item(p_id uuid, p_borrower uuid, p_borrower_name text, p_quantity int, p_due date, p_note text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_item public.items; v_loan uuid; v_free int;
begin
  perform public.assert_inventory_edit();
  select * into v_item from public.items where id = p_id for update;
  if not found then raise exception 'Gerät nicht gefunden'; end if;
  if v_item.archived_at is not null then raise exception 'Ausgemusterte/archivierte Geräte können nicht ausgeliehen werden'; end if;
  if v_item.condition in ('defekt', 'in_reparatur', 'vermisst', 'ausgemustert') then
    raise exception 'Gerät ist im Zustand „%“ und kann nicht ausgeliehen werden', v_item.condition;
  end if;
  if p_borrower is null and coalesce(trim(p_borrower_name), '') = '' then raise exception 'Bitte angeben, wer ausleiht'; end if;
  v_free := public.item_available(p_id);
  if coalesce(p_quantity, 1) > v_free then
    raise exception 'Nicht genug verfügbar (frei: %)', v_free;
  end if;
  insert into public.loans (item_id, borrower_id, borrower_name, quantity, due_at, note, created_by)
  values (p_id, p_borrower, nullif(trim(p_borrower_name), ''), coalesce(p_quantity, 1), p_due, nullif(trim(p_note), ''), auth.uid())
  returning id into v_loan;
  perform public.log_item(p_id, 'loan', jsonb_build_object('ausleihe', v_loan, 'an', coalesce(p_borrower::text, p_borrower_name),
                                                        'menge', coalesce(p_quantity, 1), 'bis', p_due));
  return v_loan;
end;
$$;

create function public.return_loan(p_loan uuid, p_condition text, p_note text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v public.loans;
begin
  perform public.assert_inventory_edit();
  select * into v from public.loans where id = p_loan and returned_at is null for update;
  if not found then raise exception 'Ausleihe nicht gefunden oder bereits zurückgegeben'; end if;
  update public.loans set returned_at = now(),
         note = coalesce(note || E'\n', '') || coalesce(nullif(trim(p_note), ''), '')
   where id = p_loan;
  if nullif(p_condition, '') is not null then
    update public.items set condition = p_condition where id = v.item_id;
  end if;
  perform public.log_item(v.item_id, 'return', jsonb_build_object('ausleihe', p_loan, 'zustand', nullif(p_condition, ''),
                                                               'notiz', nullif(trim(p_note), '')));
end;
$$;

create function public.reserve_item(p_id uuid, p_from timestamptz, p_to timestamptz, p_purpose text, p_quantity int, p_for uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_item public.items; v_res uuid; v_used int; v_period tstzrange := tstzrange(p_from, p_to, '[)');
begin
  perform public.assert_inventory_edit();
  if p_to <= p_from then raise exception 'Das Ende muss nach dem Beginn liegen'; end if;
  select * into v_item from public.items where id = p_id for update;
  if not found then raise exception 'Gerät nicht gefunden'; end if;
  if v_item.archived_at is not null then raise exception 'Archivierte Geräte können nicht reserviert werden'; end if;
  select coalesce(sum(quantity), 0) into v_used from public.reservations
   where item_id = p_id and cancelled_at is null and period && v_period;
  if v_used + coalesce(p_quantity, 1) > v_item.quantity then
    raise exception 'Konflikt: Im gewählten Zeitraum ist das Gerät bereits reserviert (frei: %)', greatest(v_item.quantity - v_used, 0);
  end if;
  insert into public.reservations (item_id, period, purpose, reserved_for, quantity, created_by)
  values (p_id, v_period, trim(p_purpose), p_for, coalesce(p_quantity, 1), auth.uid())
  returning id into v_res;
  perform public.log_item(p_id, 'reservation', jsonb_build_object('reservierung', v_res, 'von', p_from, 'bis', p_to,
                                                               'zweck', trim(p_purpose), 'menge', coalesce(p_quantity, 1)));
  return v_res;
end;
$$;

create function public.cancel_reservation(p_res uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare v public.reservations;
begin
  perform public.assert_inventory_edit();
  update public.reservations set cancelled_at = now() where id = p_res and cancelled_at is null returning * into v;
  if not found then raise exception 'Reservierung nicht gefunden'; end if;
  perform public.log_item(v.item_id, 'reservation_cancelled', jsonb_build_object('reservierung', p_res));
end;
$$;

-- ===============================================================
-- Stammdaten pflegen
-- ===============================================================

create function public.save_category(p_id uuid, p_name text, p_description text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  perform public.assert_inventory_edit();
  if p_id is null then
    insert into public.item_categories (name, description) values (trim(p_name), coalesce(trim(p_description), '')) returning id into v_id;
  else
    update public.item_categories set name = trim(p_name), description = coalesce(trim(p_description), '') where id = p_id returning id into v_id;
    if v_id is null then raise exception 'Kategorie nicht gefunden'; end if;
  end if;
  perform public.write_audit('inventory.category_saved', 'item_category', v_id::text, null, jsonb_build_object('name', trim(p_name)));
  return v_id;
end;
$$;

create function public.delete_category(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.assert_inventory_edit();
  if exists (select 1 from public.items where category_id = p_id) then
    raise exception 'Die Kategorie wird noch von Geräten verwendet';
  end if;
  delete from public.item_categories where id = p_id;
  if not found then raise exception 'Kategorie nicht gefunden'; end if;
  perform public.write_audit('inventory.category_deleted', 'item_category', p_id::text);
end;
$$;

create function public.save_location(p_id uuid, p_parent uuid, p_name text, p_kind text, p_description text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  perform public.assert_inventory_edit();
  if p_id is not null and p_parent is not null and exists (
    with recursive up as (select id, parent_id from public.locations where id = p_parent
                          union all select l.id, l.parent_id from public.locations l join up on l.id = up.parent_id)
    select 1 from up where id = p_id) then
    raise exception 'Ein Lagerort kann nicht in sich selbst liegen';
  end if;
  if p_id is null then
    insert into public.locations (parent_id, name, kind, description)
    values (p_parent, trim(p_name), coalesce(nullif(p_kind, ''), 'lager'), coalesce(trim(p_description), ''))
    returning id into v_id;
  else
    update public.locations set parent_id = p_parent, name = trim(p_name), kind = coalesce(nullif(p_kind, ''), kind),
           description = coalesce(trim(p_description), '')
     where id = p_id returning id into v_id;
    if v_id is null then raise exception 'Lagerort nicht gefunden'; end if;
  end if;
  perform public.write_audit('inventory.location_saved', 'location', v_id::text, null, jsonb_build_object('name', trim(p_name)));
  return v_id;
end;
$$;

create function public.delete_location(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.assert_inventory_edit();
  if exists (select 1 from public.items where location_id = p_id) then raise exception 'Am Lagerort liegen noch Geräte'; end if;
  if exists (select 1 from public.locations where parent_id = p_id) then raise exception 'Der Lagerort enthält noch Unterorte'; end if;
  delete from public.locations where id = p_id;
  if not found then raise exception 'Lagerort nicht gefunden'; end if;
  perform public.write_audit('inventory.location_deleted', 'location', p_id::text);
end;
$$;

-- Vollständiger Pfad eines Lagerorts, z. B. „Technikraum › Regal A › Fach 2“
create function public.location_path(p_id uuid) returns text
language sql stable set search_path = ''
as $$
  with recursive up as (
    select id, parent_id, name, 0 as depth from public.locations where id = p_id
    union all
    select l.id, l.parent_id, l.name, up.depth + 1 from public.locations l join up on l.id = up.parent_id where up.depth < 10)
  select string_agg(name, ' › ' order by depth desc) from up;
$$;

-- Übersicht (echte Zahlen aus der Datenbank)
create function public.inventory_overview() returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'geraete', count(*) filter (where archived_at is null),
    'stueck', coalesce(sum(quantity) filter (where archived_at is null), 0),
    'wert', coalesce(sum(current_value * quantity) filter (where archived_at is null), 0),
    'defekt', count(*) filter (where archived_at is null and condition in ('beschaedigt', 'defekt', 'in_reparatur')),
    'vermisst', count(*) filter (where archived_at is null and condition = 'vermisst'),
    'ausgeliehen', (select count(distinct item_id) from public.loans where returned_at is null),
    'ueberfaellig', (select count(*) from public.loans where returned_at is null and due_at < current_date),
    'unter_mindestbestand', count(*) filter (where archived_at is null and min_stock is not null
                                             and quantity < min_stock)
  ) from public.items;
$$;

-- Gerät über QR-/NFC-Kennung finden (nur für Berechtigte, liefert nur die ID)
create function public.resolve_tag(p_code text) returns uuid
language sql stable set search_path = ''
as $$
  select id from public.items where tag_code = lower(trim(p_code)) or inventory_number = upper(trim(p_code)) limit 1;
$$;

-- ===============================================================
-- Row Level Security und Rechte
-- ===============================================================

alter table public.item_categories enable row level security;
alter table public.locations enable row level security;
alter table public.items enable row level security;
alter table public.item_history enable row level security;
alter table public.loans enable row level security;
alter table public.reservations enable row level security;

revoke all on public.item_categories, public.locations, public.items, public.item_history, public.loans, public.reservations from anon;
revoke insert, update, delete, truncate on public.item_categories, public.locations, public.items, public.item_history,
  public.loans, public.reservations from authenticated;
grant select on public.item_categories, public.locations, public.items, public.item_history, public.loans, public.reservations to authenticated;

create policy "Inventar lesen" on public.item_categories for select to authenticated using (public.has_permission('inventory.view'));
create policy "Inventar lesen" on public.locations for select to authenticated using (public.has_permission('inventory.view'));
create policy "Inventar lesen" on public.items for select to authenticated using (public.has_permission('inventory.view'));
create policy "Inventar lesen" on public.item_history for select to authenticated using (public.has_permission('inventory.view'));
create policy "Inventar lesen" on public.loans for select to authenticated using (public.has_permission('inventory.view') or borrower_id = (select auth.uid()));
create policy "Inventar lesen" on public.reservations for select to authenticated using (public.has_permission('inventory.view'));

revoke all on function public.item_fields(jsonb), public.save_item(uuid, jsonb), public.set_item_photo(uuid, text),
  public.move_item(uuid, uuid), public.set_item_condition(uuid, text, text), public.archive_item(uuid, boolean),
  public.item_available(uuid), public.loan_item(uuid, uuid, text, int, date, text), public.return_loan(uuid, text, text),
  public.reserve_item(uuid, timestamptz, timestamptz, text, int, uuid), public.cancel_reservation(uuid),
  public.save_category(uuid, text, text), public.delete_category(uuid),
  public.save_location(uuid, uuid, text, text, text), public.delete_location(uuid),
  public.location_path(uuid), public.inventory_overview(), public.resolve_tag(text)
  from public, anon, authenticated;

grant execute on function public.save_item(uuid, jsonb), public.set_item_photo(uuid, text),
  public.move_item(uuid, uuid), public.set_item_condition(uuid, text, text), public.archive_item(uuid, boolean),
  public.item_available(uuid), public.loan_item(uuid, uuid, text, int, date, text), public.return_loan(uuid, text, text),
  public.reserve_item(uuid, timestamptz, timestamptz, text, int, uuid), public.cancel_reservation(uuid),
  public.save_category(uuid, text, text), public.delete_category(uuid),
  public.save_location(uuid, uuid, text, text, text), public.delete_location(uuid),
  public.location_path(uuid), public.inventory_overview(), public.resolve_tag(text)
  to authenticated;

-- Benutzer-Auswahl für Ausleihen: Namen aktiver Mitglieder für Inventar-Bearbeiter
-- (ohne weitere persönliche Daten; der Owner erscheint nicht).
create function public.member_choices() returns table (id uuid, name text)
language sql stable security definer set search_path = ''
as $$
  select p.id, trim(p.first_name || ' ' || p.last_name)
    from public.profiles p
   where public.has_permission('inventory.edit') and p.status = 'active' and not p.hidden_from_member_list
   order by p.last_name, p.first_name;
$$;
revoke all on function public.member_choices() from public, anon, authenticated;
grant execute on function public.member_choices() to authenticated;

-- ===============================================================
-- Fotos: privater Storage-Bucket
-- ===============================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('inventory-photos', 'inventory-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "Inventarfotos lesen" on storage.objects for select to authenticated
  using (bucket_id = 'inventory-photos' and public.has_permission('inventory.view'));
create policy "Inventarfotos hochladen" on storage.objects for insert to authenticated
  with check (bucket_id = 'inventory-photos' and public.has_permission('inventory.edit'));
create policy "Inventarfotos ersetzen" on storage.objects for update to authenticated
  using (bucket_id = 'inventory-photos' and public.has_permission('inventory.edit'));
create policy "Inventarfotos löschen" on storage.objects for delete to authenticated
  using (bucket_id = 'inventory-photos' and public.has_permission('inventory.edit'));

create or replace function public.health_check()
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('ok', true, 'db_time', now(), 'schema_version', '20261214000004');
$$;
