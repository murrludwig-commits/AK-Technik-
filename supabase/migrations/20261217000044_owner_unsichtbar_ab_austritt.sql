-- Unsichtbar-Modus des Owners erst NACH dem Austritt aus der Schule (31. Juli des Austrittsjahres).
-- Vorher ist der Owner sichtbar wie alle anderen. Zentral über owner_id(): Die Funktion liefert
-- den Owner nur, solange er unsichtbar ist – alle Sichtregeln (Chat, Aufträge, Aufgaben,
-- Termine, Kommentare, Stunden, Umfragen) bauen darauf auf.

create function public.owner_invisible() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.profiles
                  where is_owner and graduation_year is not null
                    and (now() at time zone 'Europe/Berlin')::date > make_date(graduation_year, 7, 31));
$$;
revoke all on function public.owner_invisible() from public, anon;
grant execute on function public.owner_invisible() to authenticated;

-- Owner nur dann, wenn er unsichtbar ist (sonst null → keine Einschränkung)
create or replace function public.owner_id() returns uuid
language sql stable security definer set search_path = ''
as $$ select id from public.profiles where is_owner and public.owner_invisible() limit 1; $$;

-- Mitgliederliste: Owner bis zum Austritt sichtbar, danach ausgeblendet (täglich abgeglichen)
create function public.sync_owner_visibility() returns void
language sql security definer set search_path = ''
as $$
  update public.profiles set hidden_from_member_list = public.owner_invisible()
   where is_owner and hidden_from_member_list is distinct from public.owner_invisible();
$$;
revoke all on function public.sync_owner_visibility() from public, anon, authenticated;
select public.sync_owner_visibility();
select cron.schedule('ak-owner-sichtbarkeit', '20 2 * * *', $cron$select public.sync_owner_visibility()$cron$);

-- Stunden-Rangliste und Umfrage-Namen: Owner nur ausgeblendet, solange unsichtbar
create or replace function public.hours_ranking(p_from date, p_to date)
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
       and (p.id = auth.uid() or v_admin or (not p.hidden_from_member_list and p.id is distinct from public.owner_id()))
  )
  select r.id, r.nm, r.n, r.ha, r.ht, (r.ha + r.ht)::numeric(8, 2),
         (rank() over (order by (r.ha + r.ht) desc))::int
    from r order by 6 desc, 2;
end;
$$;


create or replace function public.poll_results(p_poll uuid) returns jsonb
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
               and (pr.id = auth.uid() or public.viewer_is_admin() or (pr.id is distinct from public.owner_id() and not pr.hidden_from_member_list))), '[]'::jsonb) end
      ) order by o.sort) from public.poll_options o where o.poll_id = p_poll), '[]'::jsonb));
end;
$$;

