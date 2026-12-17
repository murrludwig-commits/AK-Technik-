-- Umfragen: einfache Abstimmung oder Terminfindung, optional anonym und mit Frist.
-- Bei anonymen Umfragen wird nur gespeichert, DASS jemand abgestimmt hat (poll_voters),
-- die Stimmen selbst (poll_votes) tragen keinen Namen – auch Admins sehen nicht, wer was gewählt hat.

create table public.polls (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (length(title) between 3 and 120),
  description text not null default '' check (length(description) <= 1000),
  kind        text not null check (kind in ('abstimmung', 'termin')),
  anonymous   boolean not null default false,
  multiple    boolean not null default false,
  closes_at   timestamptz,
  closed_at   timestamptz,
  reminded_at timestamptz,
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index polls_created_idx on public.polls (created_at desc);

create table public.poll_options (
  id        uuid primary key default gen_random_uuid(),
  poll_id   uuid not null references public.polls(id) on delete cascade,
  label     text not null check (length(label) between 1 and 120),
  starts_at timestamptz,
  sort      int not null default 0
);
create index poll_options_poll_idx on public.poll_options (poll_id, sort);

-- Wer hat abgestimmt (für Erinnerungen und „schon abgestimmt“), auch bei anonymen Umfragen.
create table public.poll_voters (
  poll_id  uuid not null references public.polls(id) on delete cascade,
  user_id  uuid not null references public.profiles(id) on delete cascade,
  voted_at timestamptz not null default now(),
  primary key (poll_id, user_id)
);
-- Stimmen: bei anonymen Umfragen ohne user_id.
create table public.poll_votes (
  id        uuid primary key default gen_random_uuid(),
  poll_id   uuid not null references public.polls(id) on delete cascade,
  option_id uuid not null references public.poll_options(id) on delete cascade,
  user_id   uuid references public.profiles(id) on delete cascade
);
create index poll_votes_poll_idx on public.poll_votes (poll_id, option_id);
create index poll_votes_user_idx on public.poll_votes (poll_id, user_id);

alter table public.polls enable row level security;
alter table public.poll_options enable row level security;
alter table public.poll_voters enable row level security;
alter table public.poll_votes enable row level security;
-- Umfragen und Antwortmöglichkeiten sehen alle aktiven Mitglieder; Stimmen nur über poll_results().
create policy "Umfragen lesen" on public.polls for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and (p.status = 'active' or p.is_owner)));
create policy "Antworten lesen" on public.poll_options for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and (p.status = 'active' or p.is_owner)));
create policy "Eigene Teilnahme lesen" on public.poll_voters for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.poll_votes from anon, authenticated;

insert into public.notification_kinds values
  ('umfrage', 'Umfragen: neue Umfrage und Erinnerung vor Ablauf', 50)
on conflict do nothing;

create function public.poll_is_open(p public.polls) returns boolean
language sql stable set search_path = ''
as $$ select p.closed_at is null and (p.closes_at is null or p.closes_at > now()); $$;

-- Umfrage anlegen: { title, description, kind, anonymous, multiple, closes_at, options: [{label, starts_at}] }
create function public.poll_create(p jsonb) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_kind text := coalesce(p->>'kind', 'abstimmung'); o jsonb; i int := 0; v_title text := trim(coalesce(p->>'title', ''));
begin
  perform public.assert_active_member();
  if v_kind not in ('abstimmung', 'termin') then raise exception 'Unbekannte Umfrageart'; end if;
  if jsonb_typeof(p->'options') <> 'array' or jsonb_array_length(p->'options') < 2 or jsonb_array_length(p->'options') > 20 then
    raise exception 'Bitte 2 bis 20 Antwortmöglichkeiten angeben';
  end if;
  if nullif(p->>'closes_at', '') is not null and (p->>'closes_at')::timestamptz <= now() then
    raise exception 'Die Frist muss in der Zukunft liegen';
  end if;
  insert into public.polls (title, description, kind, anonymous, multiple, closes_at, created_by)
  values (v_title, left(coalesce(p->>'description', ''), 1000), v_kind, coalesce((p->>'anonymous')::boolean, false),
          case when v_kind = 'termin' then true else coalesce((p->>'multiple')::boolean, false) end,
          nullif(p->>'closes_at', '')::timestamptz, auth.uid())
  returning id into v_id;
  for o in select * from jsonb_array_elements(p->'options') loop
    if v_kind = 'termin' and nullif(o->>'starts_at', '') is null then raise exception 'Bei der Terminfindung braucht jeder Vorschlag Datum und Uhrzeit'; end if;
    insert into public.poll_options (poll_id, label, starts_at, sort)
    values (v_id, left(trim(coalesce(o->>'label', '')), 120), nullif(o->>'starts_at', '')::timestamptz, i);
    i := i + 1;
  end loop;
  perform public.notify(array(select pr.id from public.profiles pr where pr.status = 'active' or pr.is_owner),
                        'umfrage', 'Neue Umfrage: ' || v_title,
                        case when nullif(p->>'closes_at', '') is not null then 'Abstimmen bis ' || to_char((p->>'closes_at')::timestamptz at time zone 'Europe/Berlin', 'DD.MM. HH24:MI') || ' Uhr' else '' end,
                        '/umfragen/' || v_id);
  perform public.write_audit('poll.create', 'polls', v_id::text, null, jsonb_build_object('titel', v_title, 'anonym', coalesce((p->>'anonymous')::boolean, false)));
  return v_id;
end;
$$;

-- Abstimmen (nicht anonym: Stimme änderbar; anonym: nur einmal).
create function public.poll_vote(p_poll uuid, p_options uuid[]) returns void
language plpgsql security definer set search_path = ''
as $$
declare v public.polls; n int;
begin
  perform public.assert_active_member();
  select * into v from public.polls where id = p_poll for update;
  if not found then raise exception 'Umfrage nicht gefunden'; end if;
  if not public.poll_is_open(v) then raise exception 'Die Umfrage ist beendet'; end if;
  n := coalesce(array_length(p_options, 1), 0);
  if n = 0 then raise exception 'Bitte mindestens eine Antwort wählen'; end if;
  if n > 1 and not v.multiple then raise exception 'Bei dieser Umfrage ist nur eine Antwort möglich'; end if;
  if (select count(*) from public.poll_options where poll_id = p_poll and id = any(p_options)) <> n then
    raise exception 'Ungültige Antwort';
  end if;
  if v.anonymous then
    if exists (select 1 from public.poll_voters where poll_id = p_poll and user_id = auth.uid()) then
      raise exception 'Du hast bei dieser anonymen Umfrage schon abgestimmt';
    end if;
    insert into public.poll_votes (poll_id, option_id, user_id) select p_poll, unnest(p_options), null;
  else
    delete from public.poll_votes where poll_id = p_poll and user_id = auth.uid();
    insert into public.poll_votes (poll_id, option_id, user_id) select p_poll, unnest(p_options), auth.uid();
  end if;
  insert into public.poll_voters (poll_id, user_id) values (p_poll, auth.uid())
  on conflict (poll_id, user_id) do update set voted_at = now();
end;
$$;

-- Ergebnis: Stimmen je Antwort, eigene Wahl, bei nicht-anonymen Umfragen die Namen.
create function public.poll_results(p_poll uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v public.polls;
begin
  perform public.assert_active_member();
  select * into v from public.polls where id = p_poll;
  if not found then raise exception 'Umfrage nicht gefunden'; end if;
  return jsonb_build_object(
    'teilnehmer', (select count(*) from public.poll_voters where poll_id = p_poll),
    'mitglieder', (select count(*) from public.profiles where status = 'active'),
    'abgestimmt', exists (select 1 from public.poll_voters where poll_id = p_poll and user_id = auth.uid()),
    'offen', public.poll_is_open(v),
    'optionen', coalesce((select jsonb_agg(jsonb_build_object(
        'id', o.id, 'label', o.label, 'starts_at', o.starts_at,
        'stimmen', (select count(*) from public.poll_votes pv where pv.option_id = o.id),
        'meine', (not v.anonymous and exists (select 1 from public.poll_votes pv where pv.option_id = o.id and pv.user_id = auth.uid())),
        'namen', case when v.anonymous then '[]'::jsonb else coalesce((
            select jsonb_agg(trim(pr.first_name || ' ' || pr.last_name) order by pr.first_name)
              from public.poll_votes pv join public.profiles pr on pr.id = pv.user_id
             where pv.option_id = o.id
               and (pr.id = auth.uid() or public.viewer_is_admin() or (not pr.is_owner and not pr.hidden_from_member_list))), '[]'::jsonb) end
      ) order by o.sort) from public.poll_options o where o.poll_id = p_poll), '[]'::jsonb));
end;
$$;

-- Beenden: anlegende Person oder Admin.
create function public.poll_close(p_poll uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare v public.polls;
begin
  select * into v from public.polls where id = p_poll;
  if not found then raise exception 'Umfrage nicht gefunden'; end if;
  if v.created_by is distinct from auth.uid() and not public.viewer_is_admin() then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  update public.polls set closed_at = coalesce(closed_at, now()) where id = p_poll;
end;
$$;

create function public.poll_delete(p_poll uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare v public.polls;
begin
  select * into v from public.polls where id = p_poll;
  if not found then raise exception 'Umfrage nicht gefunden'; end if;
  if v.created_by is distinct from auth.uid() and not public.viewer_is_admin() then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  delete from public.polls where id = p_poll;
  perform public.write_audit('poll.delete', 'polls', p_poll::text, jsonb_build_object('titel', v.title), null);
end;
$$;

-- Erinnerung (läuft jede Viertelstunde): 24 Stunden vor Ablauf an alle, die noch nicht abgestimmt haben.
create function public.poll_remind_due() returns int
language plpgsql security definer set search_path = ''
as $$
declare v record; n int := 0;
begin
  for v in select * from public.polls
            where closed_at is null and reminded_at is null and closes_at is not null
              and closes_at > now() and closes_at <= now() + interval '24 hours'
            for update skip locked loop
    perform public.notify(array(select pr.id from public.profiles pr
                                 where pr.status = 'active'
                                   and not exists (select 1 from public.poll_voters pv where pv.poll_id = v.id and pv.user_id = pr.id)),
                          'umfrage', 'Erinnerung: ' || v.title,
                          'Läuft ab am ' || to_char(v.closes_at at time zone 'Europe/Berlin', 'DD.MM. HH24:MI') || ' Uhr – du hast noch nicht abgestimmt.',
                          '/umfragen/' || v.id);
    update public.polls set reminded_at = now() where id = v.id;
    n := n + 1;
  end loop;
  return n;
end;
$$;
select cron.schedule('ak-umfragen', '*/15 * * * *', $$select public.poll_remind_due()$$);

do $$
declare f text;
begin
  foreach f in array array['public.poll_create(jsonb)', 'public.poll_vote(uuid, uuid[])', 'public.poll_results(uuid)',
                           'public.poll_close(uuid)', 'public.poll_delete(uuid)']
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  execute 'revoke all on function public.poll_remind_due() from public, anon, authenticated';
  execute 'revoke all on function public.poll_is_open(public.polls) from public, anon';
end $$;
