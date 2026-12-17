-- Kalender: persönliches Abo (geheimer Link für Handy-Kalender), öffentliche Termine
-- (Freigabe pro Termin) für eine Kalenderseite ohne Anmeldung.

alter table public.events add column is_public boolean not null default false;
create index events_public_idx on public.events (starts_at) where is_public and not cancelled;

-- Persönlicher Abo-Link: gespeichert wird nur der SHA-256-Hash des Tokens.
create table public.calendar_feeds (
  user_id    uuid primary key references public.profiles(id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_used  timestamptz
);
alter table public.calendar_feeds enable row level security;
create policy "Eigenes Abo lesen" on public.calendar_feeds for select to authenticated using (user_id = (select auth.uid()));

-- Neuen Abo-Link erzeugen (ersetzt den alten). Gibt das Token einmalig zurück.
create function public.calendar_feed_renew() returns text
language plpgsql security definer set search_path = ''
as $$
declare v_token text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  if not public.has_permission('calendar.view') then raise exception 'Keine Berechtigung (calendar.view)' using errcode = '42501'; end if;
  insert into public.calendar_feeds (user_id, token_hash) values (auth.uid(), encode(extensions.digest(v_token, 'sha256'), 'hex'))
  on conflict (user_id) do update set token_hash = excluded.token_hash, created_at = now(), last_used = null;
  return v_token;
end;
$$;

create function public.calendar_feed_revoke() returns void
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.calendar_feeds where user_id = auth.uid();
end;
$$;

-- Termine für einen Abo-Link (ohne Anmeldung aufrufbar). Es gelten dieselben
-- Sichtregeln wie in der App für die Person, der der Link gehört.
create function public.calendar_feed_events(p_token text)
returns table (id uuid, calendar_key text, title text, description text, location text,
               starts_at timestamptz, ends_at timestamptz, all_day boolean, cancelled boolean, updated_at timestamptz)
language plpgsql security definer set search_path = ''
as $$
declare v_user uuid;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' then return; end if;
  select f.user_id into v_user from public.calendar_feeds f where f.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  if v_user is null then return; end if;
  -- Als diese Person prüfen (Abo-Link ersetzt die Anmeldung, nur lesend)
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if not public.has_permission('calendar.view') then return; end if;
  update public.calendar_feeds set last_used = now() where user_id = v_user and (last_used is null or last_used < now() - interval '1 hour');
  return query
  select e.id, e.calendar_key, e.title, e.description, e.location, e.starts_at, e.ends_at, e.all_day, e.cancelled, e.updated_at
    from public.events e
   where e.ends_at >= now() - interval '60 days'
     and (e.order_id is null or public.can_see_order(e.order_id))
   order by e.starts_at
   limit 5000;
end;
$$;

-- Öffentliche Termine (ohne Anmeldung): nur freigegebene, nicht abgesagte, ohne Beschreibung.
create function public.public_events(p_from timestamptz, p_to timestamptz)
returns table (id uuid, title text, kind text, location text, starts_at timestamptz, ends_at timestamptz, all_day boolean)
language sql stable security definer set search_path = ''
as $$
  select e.id, e.title, e.kind, e.location, e.starts_at, e.ends_at, e.all_day
    from public.events e
   where e.is_public and not e.cancelled
     and e.starts_at < p_to and e.ends_at >= p_from
     and p_to - p_from <= interval '400 days'
   order by e.starts_at
   limit 1000;
$$;

-- Termin öffentlich zeigen oder verbergen (Kalender bearbeiten).
create function public.event_set_public(p_event uuid, p_public boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_permission('calendar.edit') then raise exception 'Keine Berechtigung (calendar.edit)' using errcode = '42501'; end if;
  update public.events set is_public = p_public where id = p_event;
  if not found then raise exception 'Termin nicht gefunden'; end if;
  perform public.write_audit('calendar.event.public', 'events', p_event::text, null, jsonb_build_object('oeffentlich', p_public));
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['public.calendar_feed_renew()', 'public.calendar_feed_revoke()', 'public.event_set_public(uuid, boolean)']
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public.calendar_feed_events(text)', 'public.public_events(timestamptz, timestamptz)']
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end $$;
