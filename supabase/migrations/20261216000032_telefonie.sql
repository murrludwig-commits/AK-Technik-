-- ===============================================================
-- Phase 11: Telefonie (Sprach-, Video- und Gruppenanrufe)
-- Direkte Verbindung zwischen den Geräten (WebRTC). Supabase vermittelt
-- nur den Verbindungsaufbau (Realtime-Broadcast auf privatem Kanal
-- „call:<id>“, nur für Teilnehmende). Kein Zusatzdienst.
-- ===============================================================

create table public.calls (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid references public.conversations(id) on delete set null,
  video           boolean not null default false,
  started_by      uuid references public.profiles(id) on delete set null,
  started_at      timestamptz not null default now(),
  answered_at     timestamptz,
  ended_at        timestamptz
);
create index calls_open_idx on public.calls (started_at) where ended_at is null;

create table public.call_participants (
  call_id    uuid not null references public.calls(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  state      text not null default 'klingelt'
             check (state in ('klingelt', 'verbunden', 'abgelehnt', 'verpasst', 'verlassen', 'besetzt')),
  joined_at  timestamptz,
  left_at    timestamptz,
  primary key (call_id, user_id)
);
create index call_participants_user_idx on public.call_participants (user_id);

create table public.call_availability (
  user_id    uuid primary key references public.profiles(id) on delete cascade,
  status     text not null default 'erreichbar' check (status in ('erreichbar', 'beschaeftigt', 'nicht_stoeren')),
  updated_at timestamptz not null default now()
);

insert into public.notification_kinds values ('anruf', 'Anrufe (eingehend und verpasst)', 15)
on conflict do nothing;

-- Max. Personen pro Anruf: Jedes Gerät verbindet sich mit jedem (ohne Server),
-- mehr als 6 überfordert Handys und Mobilfunk.
create function public.call_max_participants() returns int language sql immutable as $$ select 6 $$;

create function public.is_call_participant(p_call uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.call_participants where call_id = p_call and user_id = auth.uid()); $$;

-- Kanalname „call:<uuid>“ → Teilnahme prüfen (für Realtime-Rechte)
create function public.can_use_call_topic(p_topic text) returns boolean
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_topic !~ '^call:[0-9a-f-]{36}$' then return false; end if;
  return public.is_call_participant(substr(p_topic, 6)::uuid);
end;
$$;

alter table public.calls enable row level security;
alter table public.call_participants enable row level security;
alter table public.call_availability enable row level security;
create policy "Eigene Anrufe" on public.calls for select to authenticated using (public.is_call_participant(id));
create policy "Teilnehmende eigener Anrufe" on public.call_participants for select to authenticated
  using (public.is_call_participant(call_id));
create policy "Eigener Status" on public.call_availability for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete, truncate on public.calls, public.call_participants, public.call_availability from authenticated, anon;

-- Signale (Verbindungsaufbau) nur zwischen Teilnehmenden desselben Anrufs
create policy "Anruf-Signale lesen" on realtime.messages for select to authenticated
  using (realtime.messages.extension = 'broadcast' and public.can_use_call_topic(realtime.topic()));
create policy "Anruf-Signale senden" on realtime.messages for insert to authenticated
  with check (realtime.messages.extension = 'broadcast' and public.can_use_call_topic(realtime.topic()));

alter publication supabase_realtime add table public.call_participants;

-- ---------------------------------------------------------------
-- Hilfen
-- ---------------------------------------------------------------
create function public.call_name(p_user uuid) returns text
language sql stable security definer set search_path = ''
as $$ select coalesce(nullif(trim(first_name || ' ' || last_name), ''), 'Unbekannt') from public.profiles where id = p_user; $$;

-- Abgelaufene Anrufe aufräumen: nach 60 s ohne Annahme „verpasst“, nach 6 h beenden.
create function public.call_expire() returns void
language plpgsql security definer set search_path = ''
as $$
declare r record;
begin
  for r in
    select c.id from public.calls c
     where c.ended_at is null
       and ((c.answered_at is null and c.started_at < now() - interval '60 seconds')
         or c.started_at < now() - interval '6 hours')
  loop
    perform public.call_finish(r.id);
  end loop;
end;
$$;

-- Anruf beenden: Klingelnde werden „verpasst“ (mit Benachrichtigung), Verbundene „verlassen“.
create function public.call_finish(p_call uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare c public.calls; v_missed uuid[];
begin
  select * into c from public.calls where id = p_call for update;
  if not found or c.ended_at is not null then return; end if;
  update public.calls set ended_at = now() where id = p_call;
  with m as (
    update public.call_participants set state = 'verpasst'
     where call_id = p_call and state = 'klingelt' returning user_id
  ) select coalesce(array_agg(user_id), '{}') into v_missed from m;
  update public.call_participants set state = 'verlassen', left_at = now()
   where call_id = p_call and state = 'verbunden';
  if coalesce(array_length(v_missed, 1), 0) > 0 then
    perform public.notify(v_missed, 'anruf',
      'Verpasster ' || case when c.video then 'Videoanruf' else 'Anruf' end || ' von ' || public.call_name(c.started_by),
      to_char(c.started_at at time zone 'Europe/Berlin', 'DD.MM.YYYY HH24:MI'), '/anrufe');
  end if;
end;
$$;

-- Nach Verlassen/Ablehnen: Endet der Anruf? (weniger als 2 drin und niemand klingelt mehr,
-- oder nur noch der Anrufer ist da und niemand klingelt)
create function public.call_maybe_finish(p_call uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_connected int; v_ringing int;
begin
  select count(*) filter (where state = 'verbunden'), count(*) filter (where state = 'klingelt')
    into v_connected, v_ringing from public.call_participants where call_id = p_call;
  if v_connected = 0 or (v_connected = 1 and v_ringing = 0) then
    perform public.call_finish(p_call);
  end if;
end;
$$;

-- ---------------------------------------------------------------
-- Anruf starten: aus einem Chat (Einzel, Gruppe, Team, Auftrag, Klasse)
-- ---------------------------------------------------------------
create function public.call_start(p_conv uuid, p_video boolean) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid; c public.conversations; v_people uuid[]; u uuid; v_state text; v_ring uuid[] := '{}';
  v_caller text;
begin
  perform public.assert_chat();
  perform public.call_expire();
  select * into c from public.conversations where id = p_conv;
  if not found or not public.can_access_conversation(p_conv) then raise exception 'Kein Zugriff auf diesen Chat'; end if;
  if c.kind = 'zentral' then raise exception 'Im AK-Chat für alle gibt es keine Anrufe. Starte ihn aus einer Gruppe oder einem Einzelchat.'; end if;
  if exists (select 1 from public.call_participants p join public.calls k on k.id = p.call_id
              where p.user_id = auth.uid() and p.state = 'verbunden' and k.ended_at is null) then
    raise exception 'Du bist schon in einem Anruf.';
  end if;

  select array_agg(x) into v_people from public.conversation_participants(p_conv) x where x <> auth.uid();
  if coalesce(array_length(v_people, 1), 0) = 0 then raise exception 'In diesem Chat ist sonst niemand.'; end if;
  if array_length(v_people, 1) + 1 > public.call_max_participants() then
    raise exception 'Gruppenanrufe gehen mit höchstens % Personen. Lege dafür eine kleinere Gruppe an.', public.call_max_participants();
  end if;

  insert into public.calls (conversation_id, video, started_by) values (p_conv, coalesce(p_video, false), auth.uid())
  returning id into v_id;
  insert into public.call_participants (call_id, user_id, state, joined_at) values (v_id, auth.uid(), 'verbunden', now());

  foreach u in array v_people loop
    v_state := case
      when exists (select 1 from public.call_availability a where a.user_id = u and a.status = 'nicht_stoeren') then 'verpasst'
      when exists (select 1 from public.call_participants p join public.calls k on k.id = p.call_id
                    where p.user_id = u and p.state = 'verbunden' and k.ended_at is null) then 'besetzt'
      else 'klingelt' end;
    insert into public.call_participants (call_id, user_id, state) values (v_id, u, v_state);
    if v_state = 'klingelt' then v_ring := v_ring || u; end if;
  end loop;

  v_caller := public.call_name(auth.uid());
  if array_length(v_ring, 1) > 0 then
    perform public.notify(v_ring, 'anruf',
      case when p_video then 'Videoanruf von ' else 'Anruf von ' end || v_caller,
      case when c.kind = 'einzel' then 'Tippe zum Annehmen' else public.conversation_title(p_conv, null) end,
      '/anruf/' || v_id);
  end if;
  -- Bei „Nicht stören“ gleich als verpasst melden (ohne Klingeln)
  perform public.notify(array(select user_id from public.call_participants where call_id = v_id and state = 'verpasst'),
    'anruf', 'Verpasster Anruf von ' || v_caller, 'Du warst auf „Nicht stören“ gestellt.', '/anrufe');

  if array_length(v_ring, 1) is null then
    perform public.call_finish(v_id);
    raise exception 'Gerade ist niemand erreichbar (besetzt oder „Nicht stören“).';
  end if;
  perform public.write_audit('call.start', 'call', v_id::text, null,
    jsonb_build_object('conversation_id', p_conv, 'video', p_video, 'people', array_length(v_people, 1)));
  return v_id;
end;
$$;

create function public.call_join(p_call uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.assert_chat();
  perform public.call_expire();
  if not exists (select 1 from public.calls where id = p_call and ended_at is null) then
    raise exception 'Dieser Anruf ist schon beendet.';
  end if;
  if exists (select 1 from public.call_participants p join public.calls k on k.id = p.call_id
              where p.user_id = auth.uid() and p.state = 'verbunden' and k.ended_at is null and k.id <> p_call) then
    raise exception 'Du bist schon in einem anderen Anruf.';
  end if;
  update public.call_participants set state = 'verbunden', joined_at = coalesce(joined_at, now()), left_at = null
   where call_id = p_call and user_id = auth.uid() and state in ('klingelt', 'verbunden', 'verlassen', 'verpasst', 'besetzt');
  if not found then raise exception 'Du bist nicht zu diesem Anruf eingeladen.'; end if;
  update public.calls set answered_at = coalesce(answered_at, now()) where id = p_call;
  -- Wer schon „verpasst“ hatte, aber doch noch beitritt: Meldung als gelesen markieren
  update public.notifications set read_at = now()
   where user_id = auth.uid() and kind = 'anruf' and link = '/anruf/' || p_call and read_at is null;
end;
$$;

create function public.call_decline(p_call uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.call_participants set state = 'abgelehnt'
   where call_id = p_call and user_id = auth.uid() and state = 'klingelt';
  update public.notifications set read_at = now()
   where user_id = auth.uid() and kind = 'anruf' and link = '/anruf/' || p_call and read_at is null;
  perform public.call_maybe_finish(p_call);
end;
$$;

create function public.call_leave(p_call uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare c public.calls;
begin
  select * into c from public.calls where id = p_call;
  if not found then return; end if;
  update public.call_participants set state = 'verlassen', left_at = now()
   where call_id = p_call and user_id = auth.uid() and state = 'verbunden';
  -- Legt der Anrufer auf, bevor jemand abgenommen hat: Anruf ganz beenden.
  if c.answered_at is null and c.started_by = auth.uid() then
    perform public.call_finish(p_call);
  else
    perform public.call_maybe_finish(p_call);
  end if;
end;
$$;

-- Zustand eines Anrufs für die Anrufseite
create function public.call_state(p_call uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare c public.calls;
begin
  if not public.is_call_participant(p_call) then raise exception 'Kein Zugriff auf diesen Anruf'; end if;
  select * into c from public.calls where id = p_call;
  return jsonb_build_object(
    'id', c.id, 'video', c.video, 'started_by', c.started_by, 'caller', public.call_name(c.started_by),
    'started_at', c.started_at, 'answered_at', c.answered_at, 'ended_at', c.ended_at,
    'title', case when c.conversation_id is null then null else public.conversation_title(c.conversation_id, auth.uid()) end,
    'conversation_id', c.conversation_id,
    'participants', coalesce((select jsonb_agg(jsonb_build_object('id', p.user_id, 'name', public.call_name(p.user_id), 'state', p.state)
                                order by p.joined_at nulls last) from public.call_participants p where p.call_id = p_call), '[]'));
end;
$$;

-- Anrufverlauf (letzte 50)
create function public.call_history() returns table (
  id uuid, video boolean, started_at timestamptz, answered_at timestamptz, ended_at timestamptz,
  outgoing boolean, my_state text, title text, others text, conversation_id uuid
)
language sql stable security definer set search_path = ''
as $$
  select c.id, c.video, c.started_at, c.answered_at, c.ended_at, c.started_by = auth.uid(), me.state,
         case when c.conversation_id is null then null else public.conversation_title(c.conversation_id, auth.uid()) end,
         (select string_agg(public.call_name(o.user_id), ', ' order by public.call_name(o.user_id))
            from public.call_participants o where o.call_id = c.id and o.user_id <> auth.uid()),
         c.conversation_id
    from public.calls c join public.call_participants me on me.call_id = c.id and me.user_id = auth.uid()
   order by c.started_at desc limit 50;
$$;

create function public.call_set_availability(p_status text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_status not in ('erreichbar', 'beschaeftigt', 'nicht_stoeren') then raise exception 'Unbekannter Status'; end if;
  insert into public.call_availability (user_id, status, updated_at) values (auth.uid(), p_status, now())
  on conflict (user_id) do update set status = excluded.status, updated_at = now();
end;
$$;

revoke all on function public.call_start(uuid, boolean), public.call_join(uuid), public.call_decline(uuid),
  public.call_leave(uuid), public.call_state(uuid), public.call_history(), public.call_set_availability(text),
  public.is_call_participant(uuid), public.can_use_call_topic(text) from public, anon;
grant execute on function public.call_start(uuid, boolean), public.call_join(uuid), public.call_decline(uuid),
  public.call_leave(uuid), public.call_state(uuid), public.call_history(), public.call_set_availability(text),
  public.is_call_participant(uuid), public.can_use_call_topic(text) to authenticated;
revoke all on function public.call_finish(uuid), public.call_maybe_finish(uuid), public.call_expire(), public.call_name(uuid)
  from public, anon, authenticated;
