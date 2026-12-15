-- AK Technik Center – Phase 4: Aufgaben und Teamorganisation (Konzept §16)
-- Wie immer: Lesen über RLS, Ändern nur über geprüfte Funktionen mit Verlauf/Protokoll.
-- Hinweis: UPDATE/DELETE immer mit WHERE (Supabase safeupdate).

insert into public.permissions (key, label, category, description, phase, sort) values
  ('tasks.view', 'Aufgaben ansehen', 'Aufgaben', 'Aufgaben und Teams sehen, Freiwilligen-Aufgaben übernehmen', 4, 290);
update public.permissions set description = 'Aufgaben anlegen, zuweisen, abnehmen, Teams verwalten' where key = 'tasks.manage';

insert into public.role_permissions (role_id, permission_key)
select r.id, 'tasks.view' from public.roles r where r.key in ('admin', 'mitarbeiter', 'mitglied');

-- ===============================================================
-- Tabellen
-- ===============================================================
create table public.task_types (
  id   uuid primary key default gen_random_uuid(),
  name text not null unique check (length(name) between 2 and 60),
  sort int not null default 100
);
insert into public.task_types (name, sort) values
  ('Aufbau / Abbau', 10), ('Wartung', 20), ('Reparatur', 30), ('Inventur', 40), ('Organisation', 50), ('Einkauf', 60), ('Schulung', 70), ('Sonstiges', 90);

create table public.teams (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique check (length(name) between 2 and 60),
  description text not null default '' check (length(description) <= 300),
  created_at  timestamptz not null default now()
);

create table public.team_members (
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  is_lead boolean not null default false,
  primary key (team_id, user_id)
);

create sequence public.task_number_seq start 1;

create table public.tasks (
  id                uuid primary key default gen_random_uuid(),
  task_number       text not null unique default ('T-' || lpad(nextval('public.task_number_seq')::text, 5, '0')),
  title             text not null check (length(title) between 2 and 120),
  description       text not null default '' check (length(description) <= 4000),
  type_id           uuid references public.task_types(id) on delete set null,
  status            text not null default 'offen' check (status in
                    ('neu', 'offen', 'angenommen', 'in_bearbeitung', 'wartet', 'pausiert', 'erledigt', 'abgebrochen')),
  priority          text not null default 'mittel' check (priority in ('niedrig', 'mittel', 'hoch', 'dringend')),
  due_at            timestamptz,
  order_id          uuid references public.orders(id) on delete set null,
  team_id           uuid references public.teams(id) on delete set null,
  responsible_id    uuid references public.profiles(id) on delete set null,   -- Verantwortlich/Abnahme
  open_for_volunteers boolean not null default false,
  max_volunteers    int check (max_volunteers between 1 and 50),
  progress          int not null default 0 check (progress between 0 and 100),
  needs_approval    boolean not null default false,
  approved_by       uuid references public.profiles(id),
  approved_at       timestamptz,
  recurrence        text not null default 'keine' check (recurrence in ('keine', 'woechentlich', 'monatlich')),
  completed_at      timestamptz,
  created_by        uuid references public.profiles(id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index tasks_status_idx on public.tasks (status);
create index tasks_due_idx on public.tasks (due_at);
create index tasks_order_idx on public.tasks (order_id);
create trigger tasks_touch before update on public.tasks for each row execute function public.touch_updated_at();

create table public.task_assignees (
  task_id    uuid not null references public.tasks(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  volunteer  boolean not null default false,
  substitute_for uuid references public.profiles(id),     -- Vertretung für
  assigned_at timestamptz not null default now(),
  primary key (task_id, user_id)
);
create index task_assignees_user_idx on public.task_assignees (user_id);

create table public.task_checklist (
  id       uuid primary key default gen_random_uuid(),
  task_id  uuid not null references public.tasks(id) on delete cascade,
  text     text not null check (length(text) between 1 and 200),
  done     boolean not null default false,
  done_by  uuid references public.profiles(id),
  done_at  timestamptz,
  sort     int not null default 100
);

create table public.task_comments (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null references public.tasks(id) on delete cascade,
  user_id    uuid references public.profiles(id) on delete set null,
  body       text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);

create table public.task_time (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null references public.tasks(id) on delete cascade,
  user_id    uuid references public.profiles(id) on delete set null,
  minutes    int not null check (minutes between 1 and 1440),
  note       text check (length(note) <= 200),
  worked_on  date not null default current_date,
  created_at timestamptz not null default now()
);

create table public.task_history (
  id          bigint generated always as identity primary key,
  task_id     uuid not null references public.tasks(id) on delete cascade,
  occurred_at timestamptz not null default now(),
  actor_id    uuid references public.profiles(id),
  kind        text not null,
  data        jsonb not null default '{}'::jsonb
);
create index task_history_task_idx on public.task_history (task_id, occurred_at desc);

-- ===============================================================
-- Hilfsfunktionen
-- ===============================================================
create function public.is_task_assignee(p_task uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.task_assignees a where a.task_id = p_task and a.user_id = auth.uid())
      or exists (select 1 from public.tasks t where t.id = p_task and t.responsible_id = auth.uid())
      or exists (select 1 from public.tasks t join public.team_members m on m.team_id = t.team_id
                  where t.id = p_task and m.user_id = auth.uid());
$$;

create function public.can_see_task(p_task uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select public.has_permission('tasks.view') or public.has_permission('tasks.manage') or public.is_task_assignee(p_task); $$;

-- Bearbeiten durch Verwalter oder Beteiligte (Zugewiesene, Verantwortliche, Teammitglieder)
create function public.assert_task_work(p_task uuid) returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (public.has_permission('tasks.manage') or public.is_task_assignee(p_task)) then
    raise exception 'Keine Berechtigung für diese Aufgabe' using errcode = '42501';
  end if;
end;
$$;

create function public.assert_task_manage() returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.has_permission('tasks.manage') then
    raise exception 'Keine Berechtigung (tasks.manage)' using errcode = '42501';
  end if;
end;
$$;

create function public.log_task(p_task uuid, p_kind text, p_data jsonb) returns void
language sql security definer set search_path = ''
as $$
  insert into public.task_history (task_id, actor_id, kind, data) values (p_task, auth.uid(), p_kind, coalesce(p_data, '{}'::jsonb));
  insert into public.audit_log (actor_id, actor_type, action, entity_type, entity_id, after_data)
  values (auth.uid(), case when auth.uid() is null then 'system' else 'user' end, 'task.' || p_kind, 'task', p_task::text, p_data);
$$;

-- ===============================================================
-- Aufgaben anlegen und bearbeiten
-- ===============================================================
create function public.save_task(p_id uuid, p jsonb, p_assignees uuid[]) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_old uuid[];
begin
  perform public.assert_task_manage();
  if coalesce(length(trim(p->>'title')), 0) < 2 then raise exception 'Titel fehlt'; end if;
  if p_id is null then
    insert into public.tasks (title, description, type_id, priority, due_at, order_id, team_id, responsible_id,
                              open_for_volunteers, max_volunteers, needs_approval, recurrence, status, created_by)
    values (trim(p->>'title'), coalesce(p->>'description', ''), nullif(p->>'type_id', '')::uuid,
            coalesce(nullif(p->>'priority', ''), 'mittel'), nullif(p->>'due_at', '')::timestamptz,
            nullif(p->>'order_id', '')::uuid, nullif(p->>'team_id', '')::uuid, nullif(p->>'responsible_id', '')::uuid,
            coalesce((p->>'open_for_volunteers')::boolean, false), nullif(p->>'max_volunteers', '')::int,
            coalesce((p->>'needs_approval')::boolean, false), coalesce(nullif(p->>'recurrence', ''), 'keine'),
            case when coalesce(array_length(p_assignees, 1), 0) > 0 then 'angenommen' else 'offen' end, auth.uid())
    returning id into v_id;
    perform public.log_task(v_id, 'created', jsonb_build_object('titel', trim(p->>'title')));
  else
    update public.tasks set title = trim(p->>'title'), description = coalesce(p->>'description', ''),
           type_id = nullif(p->>'type_id', '')::uuid, priority = coalesce(nullif(p->>'priority', ''), priority),
           due_at = nullif(p->>'due_at', '')::timestamptz, order_id = nullif(p->>'order_id', '')::uuid,
           team_id = nullif(p->>'team_id', '')::uuid, responsible_id = nullif(p->>'responsible_id', '')::uuid,
           open_for_volunteers = coalesce((p->>'open_for_volunteers')::boolean, false),
           max_volunteers = nullif(p->>'max_volunteers', '')::int,
           needs_approval = coalesce((p->>'needs_approval')::boolean, false),
           recurrence = coalesce(nullif(p->>'recurrence', ''), 'keine')
     where id = p_id returning id into v_id;
    if v_id is null then raise exception 'Aufgabe nicht gefunden'; end if;
    perform public.log_task(v_id, 'updated', '{}'::jsonb);
  end if;

  -- Zuweisungen abgleichen (Freiwillige bleiben erhalten)
  select coalesce(array_agg(user_id), '{}') into v_old from public.task_assignees where task_id = v_id and not volunteer;
  delete from public.task_assignees where task_id = v_id and not volunteer and not (user_id = any(coalesce(p_assignees, '{}')));
  insert into public.task_assignees (task_id, user_id)
  select v_id, u from unnest(coalesce(p_assignees, '{}')) u
   where exists (select 1 from public.profiles where id = u and status = 'active')
  on conflict (task_id, user_id) do update set volunteer = false;
  if v_old is distinct from coalesce(p_assignees, '{}') then
    perform public.log_task(v_id, 'assigned', jsonb_build_object('personen', to_jsonb(coalesce(p_assignees, '{}'))));
  end if;
  return v_id;
end;
$$;

-- Nächste Wiederholung anlegen, wenn eine wiederkehrende Aufgabe erledigt ist
create function public.task_spawn_next(p_task uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare t public.tasks; v_id uuid; v_due timestamptz;
begin
  select * into t from public.tasks where id = p_task;
  if t.recurrence = 'keine' then return null; end if;
  v_due := coalesce(t.due_at, now()) + case when t.recurrence = 'woechentlich' then interval '7 days' else interval '1 month' end;
  insert into public.tasks (title, description, type_id, priority, due_at, team_id, responsible_id, open_for_volunteers,
                            max_volunteers, needs_approval, recurrence, status, created_by)
  values (t.title, t.description, t.type_id, t.priority, v_due, t.team_id, t.responsible_id, t.open_for_volunteers,
          t.max_volunteers, t.needs_approval, t.recurrence, 'offen', t.created_by)
  returning id into v_id;
  insert into public.task_assignees (task_id, user_id) select v_id, user_id from public.task_assignees where task_id = p_task and not volunteer;
  insert into public.task_checklist (task_id, text, sort) select v_id, text, sort from public.task_checklist where task_id = p_task;
  perform public.log_task(v_id, 'created', jsonb_build_object('wiederholung_von', t.task_number));
  return v_id;
end;
$$;

create function public.set_task_status(p_task uuid, p_status text) returns void
language plpgsql security definer set search_path = ''
as $$
declare t public.tasks;
begin
  perform public.assert_task_work(p_task);
  select * into t from public.tasks where id = p_task for update;
  if not found then raise exception 'Aufgabe nicht gefunden'; end if;
  if p_status = 'abgebrochen' and not public.has_permission('tasks.manage') then
    raise exception 'Abbrechen dürfen nur Verwalter' using errcode = '42501';
  end if;
  update public.tasks set status = p_status,
         progress = case when p_status = 'erledigt' then 100 else progress end,
         completed_at = case when p_status = 'erledigt' then coalesce(completed_at, now()) else null end,
         approved_by = case when p_status = 'erledigt' then approved_by else null end,
         approved_at = case when p_status = 'erledigt' then approved_at else null end
   where id = p_task;
  perform public.log_task(p_task, 'status', jsonb_build_object('von', t.status, 'nach', p_status));
  if p_status = 'erledigt' and t.status <> 'erledigt' and not t.needs_approval then
    perform public.task_spawn_next(p_task);
  end if;
end;
$$;

-- Abnahme durch Verantwortliche/Verwalter
create function public.approve_task(p_task uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare t public.tasks;
begin
  select * into t from public.tasks where id = p_task for update;
  if not found then raise exception 'Aufgabe nicht gefunden'; end if;
  if not (public.has_permission('tasks.manage') or t.responsible_id = auth.uid()) then
    raise exception 'Abnehmen dürfen nur Verantwortliche oder Verwalter' using errcode = '42501';
  end if;
  if t.status <> 'erledigt' then raise exception 'Nur erledigte Aufgaben können abgenommen werden'; end if;
  if t.approved_at is not null then raise exception 'Bereits abgenommen'; end if;
  update public.tasks set approved_by = auth.uid(), approved_at = now() where id = p_task;
  perform public.log_task(p_task, 'approved', '{}'::jsonb);
  perform public.task_spawn_next(p_task);
end;
$$;

create function public.set_task_progress(p_task uuid, p_progress int) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.assert_task_work(p_task);
  update public.tasks set progress = greatest(0, least(100, p_progress)),
         status = case when status in ('neu', 'offen', 'angenommen') and p_progress > 0 then 'in_bearbeitung' else status end
   where id = p_task;
  perform public.log_task(p_task, 'progress', jsonb_build_object('fortschritt', p_progress));
end;
$$;

-- Freiwillig übernehmen
create function public.volunteer_task(p_task uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare t public.tasks; v_count int;
begin
  if not (public.has_permission('tasks.view') or public.has_permission('tasks.manage')) then
    raise exception 'Keine Berechtigung (tasks.view)' using errcode = '42501';
  end if;
  select * into t from public.tasks where id = p_task for update;
  if not found then raise exception 'Aufgabe nicht gefunden'; end if;
  if not t.open_for_volunteers then raise exception 'Diese Aufgabe ist nicht für Freiwillige offen'; end if;
  if t.status in ('erledigt', 'abgebrochen') then raise exception 'Die Aufgabe ist bereits beendet'; end if;
  select count(*) into v_count from public.task_assignees where task_id = p_task;
  if t.max_volunteers is not null and v_count >= t.max_volunteers then raise exception 'Es haben sich schon genug Personen gemeldet'; end if;
  insert into public.task_assignees (task_id, user_id, volunteer) values (p_task, auth.uid(), true)
  on conflict do nothing;
  if not found then raise exception 'Du bist bereits eingeteilt'; end if;
  update public.tasks set status = case when status in ('neu', 'offen') then 'angenommen' else status end where id = p_task;
  perform public.log_task(p_task, 'volunteered', '{}'::jsonb);
end;
$$;

-- Übergabe an eine andere Person bzw. Vertretung
create function public.handover_task(p_task uuid, p_to uuid, p_substitute boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_from uuid := auth.uid();
begin
  perform public.assert_task_work(p_task);
  if not exists (select 1 from public.profiles where id = p_to and status = 'active') then raise exception 'Person nicht aktiv'; end if;
  insert into public.task_assignees (task_id, user_id, substitute_for)
  values (p_task, p_to, case when p_substitute then v_from end)
  on conflict (task_id, user_id) do update set substitute_for = excluded.substitute_for;
  if not p_substitute then
    delete from public.task_assignees where task_id = p_task and user_id = v_from and v_from <> p_to;
  end if;
  perform public.log_task(p_task, case when p_substitute then 'substitute' else 'handover' end, jsonb_build_object('an', p_to));
end;
$$;

-- Checkliste, Kommentare, Zeiten
create function public.task_checklist_add(p_task uuid, p_text text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  perform public.assert_task_work(p_task);
  insert into public.task_checklist (task_id, text, sort)
  values (p_task, trim(p_text), coalesce((select max(sort) + 10 from public.task_checklist where task_id = p_task), 10))
  returning id into v_id;
  perform public.log_task(p_task, 'checklist_added', jsonb_build_object('punkt', trim(p_text)));
  return v_id;
end;
$$;

create function public.task_checklist_toggle(p_id uuid, p_done boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare c public.task_checklist; v_total int; v_done int;
begin
  select * into c from public.task_checklist where id = p_id;
  if not found then raise exception 'Punkt nicht gefunden'; end if;
  perform public.assert_task_work(c.task_id);
  update public.task_checklist set done = p_done, done_by = case when p_done then auth.uid() end,
         done_at = case when p_done then now() end where id = p_id;
  -- Fortschritt automatisch aus der Checkliste
  select count(*), count(*) filter (where done) into v_total, v_done from public.task_checklist where task_id = c.task_id;
  update public.tasks set progress = case when v_total > 0 then (v_done * 100 / v_total) else progress end,
         status = case when status in ('neu', 'offen', 'angenommen') and v_done > 0 then 'in_bearbeitung' else status end
   where id = c.task_id and status not in ('erledigt', 'abgebrochen');
  perform public.log_task(c.task_id, case when p_done then 'checklist_done' else 'checklist_reopened' end, jsonb_build_object('punkt', c.text));
end;
$$;

create function public.task_checklist_remove(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare c public.task_checklist;
begin
  select * into c from public.task_checklist where id = p_id;
  if not found then raise exception 'Punkt nicht gefunden'; end if;
  perform public.assert_task_work(c.task_id);
  delete from public.task_checklist where id = p_id;
  perform public.log_task(c.task_id, 'checklist_removed', jsonb_build_object('punkt', c.text));
end;
$$;

create function public.task_comment(p_task uuid, p_body text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if not public.can_see_task(p_task) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  insert into public.task_comments (task_id, user_id, body) values (p_task, auth.uid(), trim(p_body)) returning id into v_id;
  perform public.log_task(p_task, 'comment', '{}'::jsonb);
  return v_id;
end;
$$;

create function public.task_log_time(p_task uuid, p_minutes int, p_note text, p_day date) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  perform public.assert_task_work(p_task);
  insert into public.task_time (task_id, user_id, minutes, note, worked_on)
  values (p_task, auth.uid(), p_minutes, nullif(trim(p_note), ''), coalesce(p_day, current_date)) returning id into v_id;
  perform public.log_task(p_task, 'time', jsonb_build_object('minuten', p_minutes));
  return v_id;
end;
$$;

-- Aufgabentypen und Teams
create function public.save_task_type(p_name text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  perform public.assert_task_manage();
  insert into public.task_types (name) values (trim(p_name)) returning id into v_id;
  perform public.write_audit('task.type_created', 'task_type', v_id::text, null, jsonb_build_object('name', trim(p_name)));
  return v_id;
end;
$$;

create function public.save_team(p_id uuid, p_name text, p_description text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  perform public.assert_task_manage();
  if p_id is null then
    insert into public.teams (name, description) values (trim(p_name), coalesce(trim(p_description), '')) returning id into v_id;
  else
    update public.teams set name = trim(p_name), description = coalesce(trim(p_description), '') where id = p_id returning id into v_id;
    if v_id is null then raise exception 'Team nicht gefunden'; end if;
  end if;
  perform public.write_audit('team.saved', 'team', v_id::text, null, jsonb_build_object('name', trim(p_name)));
  return v_id;
end;
$$;

create function public.delete_team(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.assert_task_manage();
  delete from public.teams where id = p_id;
  if not found then raise exception 'Team nicht gefunden'; end if;
  perform public.write_audit('team.deleted', 'team', p_id::text);
end;
$$;

create function public.set_team_member(p_team uuid, p_user uuid, p_lead boolean, p_remove boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.assert_task_manage();
  if p_remove then
    delete from public.team_members where team_id = p_team and user_id = p_user;
  else
    if not exists (select 1 from public.profiles where id = p_user and status = 'active') then raise exception 'Person nicht aktiv'; end if;
    insert into public.team_members (team_id, user_id, is_lead) values (p_team, p_user, coalesce(p_lead, false))
    on conflict (team_id, user_id) do update set is_lead = excluded.is_lead;
  end if;
  perform public.write_audit('team.member', 'team', p_team::text, null, jsonb_build_object('person', p_user, 'entfernt', p_remove, 'leitung', p_lead));
end;
$$;

-- Personen-Auswahl auch für Aufgabenverwalter
create or replace function public.active_members() returns table (id uuid, name text)
language sql stable security definer set search_path = ''
as $$
  select p.id, trim(p.first_name || ' ' || p.last_name) from public.profiles p
   where (public.has_permission('orders.edit') or public.has_permission('calendar.edit') or public.has_permission('orders.view')
          or public.has_permission('tasks.view') or public.has_permission('tasks.manage'))
     and p.status = 'active' and not p.hidden_from_member_list
  union
  select p.id, trim(p.first_name || ' ' || p.last_name) from public.profiles p where p.id = auth.uid() and p.is_owner
  order by 2;
$$;

-- ===============================================================
-- Row Level Security
-- ===============================================================
alter table public.task_types enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.tasks enable row level security;
alter table public.task_assignees enable row level security;
alter table public.task_checklist enable row level security;
alter table public.task_comments enable row level security;
alter table public.task_time enable row level security;
alter table public.task_history enable row level security;

revoke all on public.task_types, public.teams, public.team_members, public.tasks, public.task_assignees, public.task_checklist,
  public.task_comments, public.task_time, public.task_history from anon;
revoke insert, update, delete, truncate on public.task_types, public.teams, public.team_members, public.tasks, public.task_assignees,
  public.task_checklist, public.task_comments, public.task_time, public.task_history from authenticated;
grant select on public.task_types, public.teams, public.team_members, public.tasks, public.task_assignees, public.task_checklist,
  public.task_comments, public.task_time, public.task_history to authenticated;

create policy "Aufgabentypen lesen" on public.task_types for select to authenticated using (true);
create policy "Teams lesen" on public.teams for select to authenticated
  using (public.has_permission('tasks.view') or public.has_permission('tasks.manage'));
create policy "Teammitglieder lesen" on public.team_members for select to authenticated
  using (user_id = (select auth.uid()) or public.has_permission('tasks.view') or public.has_permission('tasks.manage'));
create policy "Aufgaben lesen" on public.tasks for select to authenticated using (public.can_see_task(id));
create policy "Zuweisungen lesen" on public.task_assignees for select to authenticated using (public.can_see_task(task_id));
create policy "Aufgaben-Checkliste lesen" on public.task_checklist for select to authenticated using (public.can_see_task(task_id));
create policy "Kommentare lesen" on public.task_comments for select to authenticated using (public.can_see_task(task_id));
create policy "Zeiten lesen" on public.task_time for select to authenticated using (public.can_see_task(task_id));
create policy "Aufgabenverlauf lesen" on public.task_history for select to authenticated using (public.can_see_task(task_id));

do $$
declare f text;
begin
  foreach f in array array['public.is_task_assignee(uuid)', 'public.can_see_task(uuid)',
    'public.save_task(uuid, jsonb, uuid[])', 'public.set_task_status(uuid, text)', 'public.approve_task(uuid)',
    'public.set_task_progress(uuid, int)', 'public.volunteer_task(uuid)', 'public.handover_task(uuid, uuid, boolean)',
    'public.task_checklist_add(uuid, text)', 'public.task_checklist_toggle(uuid, boolean)', 'public.task_checklist_remove(uuid)',
    'public.task_comment(uuid, text)', 'public.task_log_time(uuid, int, text, date)', 'public.save_task_type(text)',
    'public.save_team(uuid, text, text)', 'public.delete_team(uuid)', 'public.set_team_member(uuid, uuid, boolean, boolean)']
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public.assert_task_work(uuid)', 'public.assert_task_manage()', 'public.log_task(uuid, text, jsonb)',
                           'public.task_spawn_next(uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

create or replace function public.health_check()
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('ok', true, 'db_time', now(), 'schema_version', '20261215000011');
$$;
