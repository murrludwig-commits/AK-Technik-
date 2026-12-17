-- Freigabe im öffentlichen Kalender bleibt bei Aufträgen erhalten, auch wenn die
-- Kalendereinträge beim Speichern neu erzeugt werden (nur die Veranstaltung, nicht Auf-/Abbau).

alter table public.orders add column public_event boolean not null default false;

create or replace function public.sync_order_events(p_order uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare o public.orders; v_cancel boolean;
begin
  select * into o from public.orders where id = p_order;
  if not found then return; end if;
  delete from public.events where order_id = p_order;
  v_cancel := o.status = 'abgebrochen';
  insert into public.events (calendar_key, title, kind, description, location, starts_at, ends_at, order_id, cancelled, created_by, is_public)
  values ('veranstaltungen', o.title, 'auftrag', o.description, o.location, o.starts_at, o.ends_at, o.id, v_cancel, o.created_by, o.public_event);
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

-- Freigabe: bei Auftragsterminen zusätzlich am Auftrag merken; nur die Veranstaltung selbst.
create or replace function public.event_set_public(p_event uuid, p_public boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare e public.events;
begin
  if not public.has_permission('calendar.edit') then raise exception 'Keine Berechtigung (calendar.edit)' using errcode = '42501'; end if;
  select * into e from public.events where id = p_event;
  if not found then raise exception 'Termin nicht gefunden'; end if;
  if e.order_id is not null then
    if e.kind <> 'auftrag' then raise exception 'Nur die Veranstaltung selbst kann öffentlich werden, nicht Auf- oder Abbau'; end if;
    update public.orders set public_event = p_public where id = e.order_id;
  end if;
  update public.events set is_public = p_public where id = p_event;
  perform public.write_audit('calendar.event.public', 'events', p_event::text, null, jsonb_build_object('oeffentlich', p_public));
end;
$$;
