-- AK Info ohne KI-Schlüssel: Befehlsmodus, Erinnerungen, Wissensablage mit Volltextsuche, Signalpult-Fernbedienung.
-- Lesen über RLS/geprüfte Funktionen, Schreiben nur über geprüfte Funktionen. UPDATE/DELETE immer mit WHERE.

insert into public.permissions (key, label, category, description, phase, sort) values
  ('sound.control', 'Soundboard steuern', 'KI', 'Signalpult über AK Info fernsteuern (Sounds, Stopp, Uhr)', 8, 720);
insert into public.role_permissions (role_id, permission_key)
select r.id, 'sound.control' from public.roles r where r.key in ('admin', 'mitarbeiter');

-- Betriebsart von AK Info: feste Befehle (ohne Schlüssel) oder echte KI.
alter table public.ai_settings add column mode text not null default 'befehle' check (mode in ('befehle', 'ki'));
-- Fernbedienungs-Code aus dem Signalpult („kanal-1234“). Nur für Personen mit sound.control abrufbar.
alter table public.ai_settings add column signalpult_code text check (signalpult_code ~ '^[a-z0-9]{10,20}-[0-9]{4}$');

insert into public.notification_kinds values ('erinnerung', 'Erinnerungen an Termine und Aufträge', 15)
on conflict (key) do nothing;

-- ===============================================================
-- Erinnerungen
-- ===============================================================
create table public.reminders (
  id             uuid primary key default gen_random_uuid(),
  order_id       uuid references public.orders(id) on delete cascade,
  event_id       uuid references public.events(id) on delete cascade,   -- nur Termine ohne Auftrag
  title          text not null check (length(title) between 1 and 160),
  note           text not null default '' check (length(note) <= 300),
  starts_at      timestamptz,                                             -- Beginn des Termins (Anzeige)
  offset_minutes int check (offset_minutes between 0 and 525600),         -- null = feste Zeit
  remind_at      timestamptz not null,
  audience       text not null default 'team' check (audience in ('team', 'alle', 'ich')),
  auto           boolean not null default false,
  created_by     uuid references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now(),
  sent_at        timestamptz,
  check (num_nonnulls(order_id, event_id) <= 1)
);
create index reminders_due_idx on public.reminders (remind_at) where sent_at is null;
create index reminders_order_idx on public.reminders (order_id);
create index reminders_event_idx on public.reminders (event_id);

-- Standard-Erinnerungen: 1 Woche, 1 Tag, 1 Stunde vorher (nur wenn noch in der Zukunft).
create function public.reminder_defaults() returns int[] language sql immutable as $$ select array[10080, 1440, 60] $$;

create function public.trg_order_reminders() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.reminders (order_id, title, starts_at, offset_minutes, remind_at, audience, auto, created_by)
    select new.id, new.title, new.starts_at, m, new.starts_at - make_interval(mins => m), 'team', true, new.created_by
      from unnest(public.reminder_defaults()) m
     where new.starts_at - make_interval(mins => m) > now() and new.status not in ('abgebrochen', 'abgeschlossen');
    return new;
  end if;
  if new.status in ('abgebrochen', 'abgeschlossen') then
    delete from public.reminders where order_id = new.id and sent_at is null;
  elsif new.starts_at is distinct from old.starts_at or new.title is distinct from old.title then
    update public.reminders set starts_at = new.starts_at, title = new.title,
           remind_at = case when offset_minutes is null then remind_at else new.starts_at - make_interval(mins => offset_minutes) end
     where order_id = new.id and sent_at is null;
    delete from public.reminders where order_id = new.id and sent_at is null and offset_minutes is not null and remind_at <= now();
  end if;
  return new;
end;
$$;
create trigger order_reminders after insert or update on public.orders
for each row execute function public.trg_order_reminders();

create function public.trg_event_reminders() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.order_id is not null or new.kind = 'ferien' then return new; end if;
  if tg_op = 'INSERT' then
    insert into public.reminders (event_id, title, starts_at, offset_minutes, remind_at, audience, auto, created_by)
    select new.id, new.title, new.starts_at, m, new.starts_at - make_interval(mins => m), 'team', true, new.created_by
      from unnest(public.reminder_defaults()) m
     where new.starts_at - make_interval(mins => m) > now() and not new.cancelled;
    return new;
  end if;
  if new.cancelled then
    delete from public.reminders where event_id = new.id and sent_at is null;
  elsif new.starts_at is distinct from old.starts_at or new.title is distinct from old.title then
    update public.reminders set starts_at = new.starts_at, title = new.title,
           remind_at = case when offset_minutes is null then remind_at else new.starts_at - make_interval(mins => offset_minutes) end
     where event_id = new.id and sent_at is null;
    delete from public.reminders where event_id = new.id and sent_at is null and offset_minutes is not null and remind_at <= now();
  end if;
  return new;
end;
$$;
create trigger event_reminders after insert or update on public.events
for each row execute function public.trg_event_reminders();

-- Empfänger einer Erinnerung.
create function public.reminder_recipients(r public.reminders) returns uuid[]
language sql stable security definer set search_path = ''
as $$
  select case
    when r.audience = 'alle' then array(select id from public.profiles where status = 'active' or is_owner)
    when r.audience = 'ich' then array[r.created_by]
    when r.order_id is not null then
      array(select user_id from public.order_members where order_id = r.order_id
            union select lead_id from public.orders where id = r.order_id and lead_id is not null
            union select r.created_by where r.created_by is not null)
    when r.event_id is not null then
      array(select user_id from public.event_attendees where event_id = r.event_id and response <> 'abgesagt'
            union select r.created_by where r.created_by is not null)
    else array[r.created_by] end;
$$;
revoke all on function public.reminder_recipients(public.reminders) from public, anon, authenticated;

-- Bestehende künftige Aufträge und Termine bekommen ebenfalls die Standard-Erinnerungen.
insert into public.reminders (order_id, title, starts_at, offset_minutes, remind_at, audience, auto, created_by)
select o.id, o.title, o.starts_at, m, o.starts_at - make_interval(mins => m), 'team', true, o.created_by
  from public.orders o, unnest(public.reminder_defaults()) m
 where o.starts_at - make_interval(mins => m) > now() and o.status not in ('abgebrochen', 'abgeschlossen');
insert into public.reminders (event_id, title, starts_at, offset_minutes, remind_at, audience, auto, created_by)
select e.id, e.title, e.starts_at, m, e.starts_at - make_interval(mins => m), 'team', true, e.created_by
  from public.events e, unnest(public.reminder_defaults()) m
 where e.order_id is null and e.kind <> 'ferien' and not e.cancelled and e.starts_at - make_interval(mins => m) > now();

-- Wird jede Minute vom Zeitplan aufgerufen.
create function public.process_due_reminders() returns int
language plpgsql security definer set search_path = ''
as $$
declare r public.reminders; v_n int := 0; v_when text;
begin
  for r in select * from public.reminders where sent_at is null and remind_at <= now() order by remind_at limit 200 for update skip locked loop
    v_when := case when r.starts_at is null then ''
              else to_char(r.starts_at at time zone 'Europe/Berlin', 'DD.MM.YYYY, HH24:MI') || ' Uhr' end;
    perform public.notify(public.reminder_recipients(r), 'erinnerung',
      'Erinnerung: ' || r.title,
      concat_ws(' · ', nullif(v_when, ''), nullif(r.note, '')),
      case when r.order_id is not null then '/auftraege/' || r.order_id
           when r.event_id is not null then '/kalender/' || r.event_id else '/erinnerungen' end);
    update public.reminders set sent_at = now() where id = r.id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke all on function public.process_due_reminders() from public, anon, authenticated;
select cron.schedule('ak-erinnerungen', '* * * * *', $$select public.process_due_reminders()$$);

-- Darf ich die Erinnerung sehen/ändern? (Termin/Auftrag sichtbar oder eigene)
create function public.can_see_reminder(r public.reminders) returns boolean
language sql stable security definer set search_path = ''
as $$
  select r.created_by = auth.uid()
      or auth.uid() = any(public.reminder_recipients(r))
      or (r.order_id is not null and public.has_permission('orders.edit'))
      or (r.event_id is not null and public.has_permission('calendar.edit'));
$$;

create function public.can_edit_reminder(r public.reminders) returns boolean
language sql stable security definer set search_path = ''
as $$
  select r.created_by = auth.uid()
      or (r.order_id is not null and public.has_permission('orders.edit'))
      or (r.event_id is not null and public.has_permission('calendar.edit'));
$$;

-- Erinnerung anlegen/ändern. p: { order_id | event_id, title, note, offset_minutes | remind_at, audience }
create function public.save_reminder(p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare r public.reminders; v_start timestamptz; v_title text; v_off int; v_at timestamptz; v_aud text; v_id uuid;
        v_order uuid := nullif(p ->> 'order_id', '')::uuid; v_event uuid := nullif(p ->> 'event_id', '')::uuid;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  if p_id is not null then
    select * into r from public.reminders where id = p_id for update;
    if not found then raise exception 'Erinnerung nicht gefunden'; end if;
    if not public.can_edit_reminder(r) then raise exception 'Keine Berechtigung für diese Erinnerung' using errcode = '42501'; end if;
    v_order := r.order_id; v_event := r.event_id;
  end if;
  if v_order is not null then
    if not (public.has_permission('orders.view') or public.has_permission('orders.edit')) then raise exception 'Keine Berechtigung (orders.view)' using errcode = '42501'; end if;
    select starts_at, title into v_start, v_title from public.orders where id = v_order;
    if v_start is null then raise exception 'Auftrag nicht gefunden'; end if;
  elsif v_event is not null then
    if not public.has_permission('calendar.view') then raise exception 'Keine Berechtigung (calendar.view)' using errcode = '42501'; end if;
    select starts_at, title into v_start, v_title from public.events where id = v_event;
    if v_start is null then raise exception 'Termin nicht gefunden'; end if;
  end if;
  v_title := coalesce(nullif(trim(p ->> 'title'), ''), v_title);
  if v_title is null or length(v_title) > 160 then raise exception 'Bitte einen Titel (max. 160 Zeichen) angeben'; end if;
  v_off := nullif(p ->> 'offset_minutes', '')::int;
  if v_off is not null and v_start is not null then v_at := v_start - make_interval(mins => v_off);
  else v_at := nullif(p ->> 'remind_at', '')::timestamptz; v_off := null; end if;
  if v_at is null then raise exception 'Bitte einen Zeitpunkt angeben'; end if;
  if v_at <= now() then raise exception 'Der Erinnerungszeitpunkt liegt in der Vergangenheit'; end if;
  v_aud := coalesce(nullif(p ->> 'audience', ''), case when v_order is null and v_event is null then 'ich' else 'team' end);
  if v_aud not in ('team', 'alle', 'ich') then raise exception 'Ungültige Empfänger'; end if;
  if v_aud = 'alle' and not (public.has_permission('messages.manage') or public.has_permission('orders.edit') or public.has_permission('calendar.edit')) then
    raise exception 'Erinnerungen an alle dürfen nur Verantwortliche anlegen' using errcode = '42501';
  end if;
  if p_id is null then
    insert into public.reminders (order_id, event_id, title, note, starts_at, offset_minutes, remind_at, audience, created_by)
    values (v_order, v_event, v_title, left(coalesce(p ->> 'note', ''), 300), v_start, v_off, v_at, v_aud, auth.uid())
    returning id into v_id;
  else
    update public.reminders set title = v_title, note = left(coalesce(p ->> 'note', ''), 300), offset_minutes = v_off,
           remind_at = v_at, audience = v_aud, auto = false, sent_at = null
     where id = p_id;
    v_id := p_id;
  end if;
  return v_id;
end;
$$;

create function public.delete_reminder(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare r public.reminders;
begin
  select * into r from public.reminders where id = p_id;
  if not found then raise exception 'Erinnerung nicht gefunden'; end if;
  if not public.can_edit_reminder(r) then raise exception 'Keine Berechtigung für diese Erinnerung' using errcode = '42501'; end if;
  delete from public.reminders where id = p_id;
end;
$$;

alter table public.reminders enable row level security;
revoke all on public.reminders from anon;
revoke insert, update, delete, truncate on public.reminders from authenticated;
create policy "Erinnerungen lesen" on public.reminders for select to authenticated using (public.can_see_reminder(reminders));

-- ===============================================================
-- Wissensablage (Anleitungen, Datenblätter) mit Volltextsuche
-- ===============================================================
create table public.knowledge_docs (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (length(title) between 2 and 120),
  file_path   text,
  mime        text,
  size_bytes  int,
  content     text not null default '' check (length(content) <= 2000000),
  tsv         tsvector generated always as (to_tsvector('german', title || ' ' || content)) stored,
  uploaded_by uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index knowledge_docs_tsv_idx on public.knowledge_docs using gin (tsv);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('knowledge', 'knowledge', false, 20971520, array['application/pdf', 'text/plain', 'text/markdown', 'text/csv'])
on conflict (id) do nothing;
create policy "Wissen lesen" on storage.objects for select to authenticated
  using (bucket_id = 'knowledge' and public.has_permission('ai.use'));
create policy "Wissen hochladen" on storage.objects for insert to authenticated
  with check (bucket_id = 'knowledge' and public.has_permission('ai.manage'));
create policy "Wissen löschen" on storage.objects for delete to authenticated
  using (bucket_id = 'knowledge' and public.has_permission('ai.manage'));

create function public.save_knowledge_doc(p_title text, p_path text, p_mime text, p_size int, p_content text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if not public.has_permission('ai.manage') then raise exception 'Keine Berechtigung (ai.manage)' using errcode = '42501'; end if;
  if length(trim(coalesce(p_title, ''))) < 2 then raise exception 'Bitte einen Titel angeben'; end if;
  insert into public.knowledge_docs (title, file_path, mime, size_bytes, content, uploaded_by)
  values (left(trim(p_title), 120), p_path, p_mime, p_size, left(coalesce(p_content, ''), 2000000), auth.uid())
  returning id into v_id;
  perform public.write_audit('knowledge.upload', 'knowledge_doc', v_id::text, null, jsonb_build_object('titel', p_title), '{}'::jsonb);
  return v_id;
end;
$$;

create function public.delete_knowledge_doc(p_id uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare v_path text; v_title text;
begin
  if not public.has_permission('ai.manage') then raise exception 'Keine Berechtigung (ai.manage)' using errcode = '42501'; end if;
  select file_path, title into v_path, v_title from public.knowledge_docs where id = p_id;
  if v_title is null then raise exception 'Dokument nicht gefunden'; end if;
  delete from public.knowledge_docs where id = p_id;
  perform public.write_audit('knowledge.delete', 'knowledge_doc', p_id::text, jsonb_build_object('titel', v_title), null, '{}'::jsonb);
  return v_path;
end;
$$;

alter table public.knowledge_docs enable row level security;
revoke all on public.knowledge_docs from anon;
revoke insert, update, delete, truncate on public.knowledge_docs from authenticated;
create policy "Wissen lesen" on public.knowledge_docs for select to authenticated using (public.has_permission('ai.use') or public.has_permission('ai.manage'));

-- Suche mit Fundstellen in Anleitungen und Aufträgen (nur was man sehen darf).
create function public.search_knowledge(p_q text) returns table (
  source text, ref_id uuid, title text, snippet text, rank real
)
language plpgsql stable security definer set search_path = ''
as $$
declare q tsquery;
begin
  if length(trim(coalesce(p_q, ''))) < 2 then return; end if;
  q := websearch_to_tsquery('german', p_q);
  if public.has_permission('ai.use') or public.has_permission('ai.manage') then
    return query
      select 'anleitung'::text, d.id, d.title,
             ts_headline('german', d.content, q, 'StartSel=«,StopSel=»,MaxWords=40,MinWords=15,MaxFragments=2,FragmentDelimiter= … '),
             ts_rank(d.tsv, q)
        from public.knowledge_docs d where d.tsv @@ q;
  end if;
  if public.has_permission('orders.view') or public.has_permission('orders.edit') then
    return query
      select 'auftrag'::text, o.id, o.order_number || ' · ' || o.title,
             ts_headline('german', concat_ws(E'\n', o.description, o.requirements, o.setup_plan, o.report, o.problems,
                         (select string_agg(c.text, E'\n') from public.order_checklist c where c.order_id = o.id)),
                         q, 'StartSel=«,StopSel=»,MaxWords=40,MinWords=15,MaxFragments=2,FragmentDelimiter= … '),
             ts_rank(to_tsvector('german', concat_ws(' ', o.title, o.description, o.requirements, o.setup_plan, o.report, o.problems)), q)
        from public.orders o
       where to_tsvector('german', concat_ws(' ', o.title, o.description, o.requirements, o.setup_plan, o.report, o.problems,
                         (select string_agg(c.text, ' ') from public.order_checklist c where c.order_id = o.id))) @@ q;
  end if;
end;
$$;

-- Signalpult-Code nur für Personen mit sound.control
create function public.signalpult_code() returns text
language sql stable security definer set search_path = ''
as $$ select case when public.has_permission('sound.control') then signalpult_code end from public.ai_settings; $$;

create function public.ai_save_extras(p_mode text, p_signalpult_code text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_permission('ai.manage') then raise exception 'Keine Berechtigung (ai.manage)' using errcode = '42501'; end if;
  if p_mode not in ('befehle', 'ki') then raise exception 'Ungültige Betriebsart'; end if;
  update public.ai_settings set mode = p_mode, signalpult_code = nullif(lower(trim(p_signalpult_code)), ''),
         updated_by = auth.uid(), updated_at = now()
   where id;
  perform public.write_audit('ai.extras', 'ai', null, null, jsonb_build_object('betriebsart', p_mode, 'signalpult', p_signalpult_code is not null and p_signalpult_code <> ''), '{}'::jsonb);
end;
$$;

-- Betriebsart für alle mit ai.use sichtbar (ohne die übrigen Einstellungen)
create function public.ai_mode() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('mode', mode, 'enabled', enabled, 'name', assistant_name)
    from public.ai_settings where public.has_permission('ai.use') or public.has_permission('ai.manage');
$$;

create or replace function public.health_check()
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('ok', true, 'db_time', now(), 'schema_version', '20261215000014');
$$;
