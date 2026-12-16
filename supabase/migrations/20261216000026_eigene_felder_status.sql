-- Phase 10 (Teil 4): Eigene Felder und eigene Status (Owner).
-- Zusatzfelder für Geräte, Aufträge und Aufgaben (Werte als JSON am Eintrag),
-- vorhandene Status umbenennen und eigene Zusatzstatus anlegen, die einem festen Grundstatus zugeordnet sind.

create table public.custom_fields (
  id         uuid primary key default gen_random_uuid(),
  entity     text not null check (entity in ('item', 'order', 'task')),
  label      text not null check (length(label) between 2 and 60),
  kind       text not null check (kind in ('text', 'zahl', 'datum', 'janein', 'auswahl')),
  options    text[] not null default '{}',
  hint       text not null default '' check (length(hint) <= 200),
  sort       int not null default 100,
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  unique (entity, label),
  check (kind <> 'auswahl' or cardinality(options) between 2 and 30)
);

alter table public.items  add column custom jsonb not null default '{}'::jsonb;
alter table public.orders add column custom jsonb not null default '{}'::jsonb;
alter table public.tasks  add column custom jsonb not null default '{}'::jsonb;

create table public.status_overrides (
  entity text not null check (entity in ('order', 'task')),
  status text not null,
  label  text not null check (length(label) between 2 and 40),
  primary key (entity, status)
);

create table public.custom_statuses (
  id          uuid primary key default gen_random_uuid(),
  entity      text not null check (entity in ('order', 'task')),
  label       text not null check (length(label) between 2 and 40),
  base_status text not null,
  sort        int not null default 100,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (entity, label),
  check ((entity = 'order' and base_status in ('neu', 'offen', 'planung', 'freigegeben', 'in_bearbeitung', 'aufbau', 'laeuft', 'abbau', 'abgeschlossen', 'abgebrochen', 'pausiert'))
      or (entity = 'task' and base_status in ('neu', 'offen', 'angenommen', 'in_bearbeitung', 'wartet', 'pausiert', 'erledigt', 'abgebrochen')))
);

alter table public.orders add column custom_status_id uuid references public.custom_statuses(id) on delete set null;
alter table public.tasks  add column custom_status_id uuid references public.custom_statuses(id) on delete set null;

-- Ändert sich der Grundstatus auf anderem Weg, passt der Zusatzstatus nicht mehr und wird entfernt
create function public.trg_clear_custom_status() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.custom_status_id is not null and new.status is distinct from old.status
     and new.custom_status_id is not distinct from old.custom_status_id
     and not exists (select 1 from public.custom_statuses c where c.id = new.custom_status_id and c.base_status = new.status) then
    new.custom_status_id := null;
  end if;
  return new;
end;
$$;
create trigger orders_clear_custom_status before update on public.orders for each row execute function public.trg_clear_custom_status();
create trigger tasks_clear_custom_status before update on public.tasks for each row execute function public.trg_clear_custom_status();

alter table public.custom_fields enable row level security;
alter table public.status_overrides enable row level security;
alter table public.custom_statuses enable row level security;
revoke all on public.custom_fields, public.status_overrides, public.custom_statuses from anon, authenticated;
grant select on public.custom_fields, public.status_overrides, public.custom_statuses to authenticated;
create policy custom_fields_read on public.custom_fields for select to authenticated using (true);
create policy status_overrides_read on public.status_overrides for select to authenticated using (true);
create policy custom_statuses_read on public.custom_statuses for select to authenticated using (true);

-- Statusnamen für die Oberfläche kommen mit dem Systemzustand (eine Abfrage pro Seite)
create or replace function public.system_state_public() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'maintenance', s.maintenance, 'maintenance_message', s.maintenance_message,
    'emergency', s.emergency, 'emergency_message', s.emergency_message,
    'since', s.updated_at,
    'blocked', case when auth.uid() is null then (s.maintenance or s.emergency)
                    else (s.maintenance or s.emergency) and not public.is_system_admin(auth.uid()) end,
    'disabled', (select coalesce(jsonb_agg(jsonb_build_object('key', f.key, 'label', f.label) order by f.sort), '[]'::jsonb)
                   from public.feature_flags f where not f.enabled),
    'status_labels', (select coalesce(jsonb_object_agg(o.entity || ':' || o.status, o.label), '{}'::jsonb) from public.status_overrides o),
    'custom_statuses', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'entity', c.entity, 'label', c.label, 'base', c.base_status, 'active', c.active)
                          order by c.entity, c.sort, c.label), '[]'::jsonb) from public.custom_statuses c))
  from public.system_state s;
$$;

-- ---------------------------------------------------------------
-- Verwaltung (Owner)
create function public.custom_field_save(p_id uuid, p_entity text, p_label text, p_kind text, p_options text[], p_hint text, p_active boolean) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_opts text[];
begin
  if not public.is_owner() then raise exception 'Eigene Felder legt der Owner fest' using errcode = '42501'; end if;
  select coalesce(array_agg(distinct left(trim(o), 60)) filter (where trim(o) <> ''), '{}') into v_opts from unnest(coalesce(p_options, '{}')) o;
  if p_id is null then
    insert into public.custom_fields (entity, label, kind, options, hint, sort)
    values (p_entity, trim(p_label), p_kind, case when p_kind = 'auswahl' then v_opts else '{}' end, left(trim(coalesce(p_hint, '')), 200),
            coalesce((select max(sort) + 10 from public.custom_fields where entity = p_entity), 10))
    returning id into v_id;
  else
    update public.custom_fields set label = trim(p_label), options = case when kind = 'auswahl' then v_opts else '{}' end,
           hint = left(trim(coalesce(p_hint, '')), 200), active = coalesce(p_active, active)
     where id = p_id returning id into v_id;
    if v_id is null then raise exception 'Feld nicht gefunden'; end if;
  end if;
  perform public.write_audit('custom.field', 'custom_field', v_id::text, null,
    jsonb_build_object('bereich', p_entity, 'name', trim(p_label), 'art', p_kind, 'aktiv', p_active), '{}'::jsonb);
  return v_id;
exception when unique_violation then
  raise exception 'Ein Feld mit diesem Namen gibt es in diesem Bereich schon';
end;
$$;
revoke all on function public.custom_field_save(uuid, text, text, text, text[], text, boolean) from public, anon;
grant execute on function public.custom_field_save(uuid, text, text, text, text[], text, boolean) to authenticated;

create function public.status_override_save(p_entity text, p_status text, p_label text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_owner() then raise exception 'Statusnamen legt der Owner fest' using errcode = '42501'; end if;
  if nullif(trim(coalesce(p_label, '')), '') is null then
    delete from public.status_overrides where entity = p_entity and status = p_status;
  else
    insert into public.status_overrides (entity, status, label) values (p_entity, p_status, trim(p_label))
    on conflict (entity, status) do update set label = excluded.label;
  end if;
  perform public.write_audit('custom.status_name', 'status', p_entity || ':' || p_status, null,
    jsonb_build_object('name', nullif(trim(coalesce(p_label, '')), '')), '{}'::jsonb);
end;
$$;
revoke all on function public.status_override_save(text, text, text) from public, anon;
grant execute on function public.status_override_save(text, text, text) to authenticated;

create function public.custom_status_save(p_id uuid, p_entity text, p_label text, p_base text, p_active boolean) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if not public.is_owner() then raise exception 'Eigene Status legt der Owner fest' using errcode = '42501'; end if;
  if p_id is null then
    insert into public.custom_statuses (entity, label, base_status, sort)
    values (p_entity, trim(p_label), p_base, coalesce((select max(sort) + 10 from public.custom_statuses where entity = p_entity), 10))
    returning id into v_id;
  else
    update public.custom_statuses set label = trim(p_label), active = coalesce(p_active, active) where id = p_id returning id into v_id;
    if v_id is null then raise exception 'Status nicht gefunden'; end if;
  end if;
  perform public.write_audit('custom.status', 'custom_status', v_id::text, null,
    jsonb_build_object('bereich', p_entity, 'name', trim(p_label), 'grundstatus', p_base, 'aktiv', p_active), '{}'::jsonb);
  return v_id;
exception when unique_violation then
  raise exception 'Diesen Status gibt es schon';
end;
$$;
revoke all on function public.custom_status_save(uuid, text, text, text, boolean) from public, anon;
grant execute on function public.custom_status_save(uuid, text, text, text, boolean) to authenticated;

-- ---------------------------------------------------------------
-- Verwendung
-- Prüft und speichert die Werte der eigenen Felder eines Eintrags
create function public.set_custom_values(p_entity text, p_id uuid, p_values jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare f public.custom_fields; v_out jsonb := '{}'::jsonb; v text; v_old jsonb;
begin
  if p_entity = 'item' then
    perform public.assert_inventory_edit();
    select custom into v_old from public.items where id = p_id;
  elsif p_entity = 'order' then
    if not (public.has_permission('orders.edit') or exists (select 1 from public.orders where id = p_id and lead_id = auth.uid())) then
      raise exception 'Keine Berechtigung für diesen Auftrag' using errcode = '42501';
    end if;
    select custom into v_old from public.orders where id = p_id;
  elsif p_entity = 'task' then
    perform public.assert_task_work(p_id);
    select custom into v_old from public.tasks where id = p_id;
  else
    raise exception 'Unbekannter Bereich';
  end if;
  if v_old is null then raise exception 'Eintrag nicht gefunden'; end if;

  -- Werte inaktiver Felder bleiben erhalten
  select coalesce(jsonb_object_agg(k, val), '{}'::jsonb) into v_out from jsonb_each(v_old) e(k, val)
   where exists (select 1 from public.custom_fields c where c.id::text = e.k and c.entity = p_entity and not c.active);

  for f in select * from public.custom_fields where entity = p_entity and active loop
    v := nullif(trim(coalesce(p_values ->> f.id::text, '')), '');
    continue when v is null;
    if f.kind = 'text' then v_out := v_out || jsonb_build_object(f.id::text, left(v, 500));
    elsif f.kind = 'zahl' then
      if replace(v, ',', '.') !~ '^-?\d+(\.\d+)?$' then raise exception '„%“ braucht eine Zahl', f.label; end if;
      v_out := v_out || jsonb_build_object(f.id::text, replace(v, ',', '.')::numeric);
    elsif f.kind = 'datum' then
      if v !~ '^\d{4}-\d{2}-\d{2}$' then raise exception '„%“ braucht ein Datum', f.label; end if;
      v_out := v_out || jsonb_build_object(f.id::text, v::date);
    elsif f.kind = 'janein' then v_out := v_out || jsonb_build_object(f.id::text, v in ('on', 'true', 'ja', '1'));
    elsif f.kind = 'auswahl' then
      if not v = any(f.options) then raise exception 'Ungültige Auswahl bei „%“', f.label; end if;
      v_out := v_out || jsonb_build_object(f.id::text, v);
    end if;
  end loop;

  if p_entity = 'item' then
    update public.items set custom = v_out where id = p_id;
    perform public.log_item(p_id, 'custom_fields', jsonb_build_object('felder', v_out));
  elsif p_entity = 'order' then
    update public.orders set custom = v_out where id = p_id;
    perform public.log_order(p_id, 'custom_fields', jsonb_build_object('felder', v_out));
  else
    update public.tasks set custom = v_out where id = p_id;
    perform public.log_task(p_id, 'custom_fields', jsonb_build_object('felder', v_out));
  end if;
end;
$$;
revoke all on function public.set_custom_values(text, uuid, jsonb) from public, anon;
grant execute on function public.set_custom_values(text, uuid, jsonb) to authenticated;

-- Eigenen Zusatzstatus setzen: setzt zugleich den passenden Grundstatus (mit allen bestehenden Regeln)
create function public.set_custom_status(p_entity text, p_id uuid, p_custom uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare c public.custom_statuses; v_status text;
begin
  if p_custom is not null then
    select * into c from public.custom_statuses where id = p_custom and entity = p_entity and active;
    if not found then raise exception 'Status nicht gefunden'; end if;
  end if;
  if p_entity = 'order' then
    select status into v_status from public.orders where id = p_id;
    if v_status is null then raise exception 'Auftrag nicht gefunden'; end if;
    if c.id is not null and c.base_status <> v_status then perform public.set_order_status(p_id, c.base_status); end if;
    if not (public.has_permission('orders.edit') or exists (select 1 from public.orders where id = p_id and lead_id = auth.uid())) then
      raise exception 'Keine Berechtigung für diesen Auftrag' using errcode = '42501';
    end if;
    update public.orders set custom_status_id = c.id where id = p_id;
    perform public.log_order(p_id, 'custom_status', jsonb_build_object('status', c.label));
  elsif p_entity = 'task' then
    select status into v_status from public.tasks where id = p_id;
    if v_status is null then raise exception 'Aufgabe nicht gefunden'; end if;
    if c.id is not null and c.base_status <> v_status then perform public.set_task_status(p_id, c.base_status); end if;
    perform public.assert_task_work(p_id);
    update public.tasks set custom_status_id = c.id where id = p_id;
    perform public.log_task(p_id, 'custom_status', jsonb_build_object('status', c.label));
  else
    raise exception 'Unbekannter Bereich';
  end if;
end;
$$;
revoke all on function public.set_custom_status(text, uuid, uuid) from public, anon;
grant execute on function public.set_custom_status(text, uuid, uuid) to authenticated;

create or replace function public.health_check() returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('ok', true, 'db_time', now(), 'schema_version', '20261216000026');
$$;
