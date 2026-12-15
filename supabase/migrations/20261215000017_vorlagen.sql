-- AK Technik Center – Phase 6 (Teil 2): Vorlagen (Konzept §9)
-- Vorlagenarten (erweiterbar), gemeinsame Bibliothek mit Admin-Freigabe, private Vorlagen,
-- Versionen, Favoriten, Vorlage aus Auftrag, Auftrag aus Vorlage, Checkliste in Auftrag übernehmen.
-- Inhalt (content) wird serverseitig bereinigt: nur bekannte Felder, Längen begrenzt.
-- UPDATE/DELETE immer mit WHERE.

insert into public.permissions (key, label, category, description, phase, sort) values
  ('templates.use', 'Vorlagen verwenden', 'Vorlagen', 'Freigegebene Vorlagen nutzen, eigene private Vorlagen anlegen', 6, 500),
  ('templates.manage', 'Vorlagen bearbeiten', 'Vorlagen', 'Gemeinsame Vorlagen anlegen und bearbeiten (Änderungen brauchen eine Freigabe)', 6, 505),
  ('templates.approve', 'Vorlagen freigeben', 'Vorlagen', 'Gemeinsame Vorlagen freigeben, ablehnen, archivieren; Vorlagenarten verwalten', 6, 510)
-- templates.manage gab es schon als Platzhalter aus der Grundausstattung (nur Admin): jetzt mit Beschreibung
on conflict (key) do update set label = excluded.label, category = excluded.category, description = excluded.description, sort = excluded.sort;
insert into public.role_permissions (role_id, permission_key)
select r.id, 'templates.use' from public.roles r where r.key in ('admin', 'mitarbeiter', 'mitglied') on conflict do nothing;
insert into public.role_permissions (role_id, permission_key)
select r.id, 'templates.manage' from public.roles r where r.key in ('admin', 'mitarbeiter') on conflict do nothing;
insert into public.role_permissions (role_id, permission_key)
select r.id, 'templates.approve' from public.roles r where r.key = 'admin' on conflict do nothing;

insert into public.notification_kinds (key, label, sort) values ('vorlage', 'Vorlagen: Freigaben und Änderungen', 85)
on conflict (key) do nothing;

-- ===============================================================
-- Tabellen
-- ===============================================================
-- kind bestimmt Editor und Verwendung:
--   auftrag    → Auftrag daraus anlegen
--   checkliste → Punkte in einen Auftrag übernehmen
--   nachricht  → in einen Chat senden
--   dokument   → Text mit Checkliste, drucken / als Word exportieren
create table public.template_types (
  id         uuid primary key default gen_random_uuid(),
  label      text not null unique check (length(label) between 2 and 60),
  kind       text not null check (kind in ('auftrag', 'checkliste', 'nachricht', 'dokument')),
  sort       int not null default 100,
  created_at timestamptz not null default now()
);
insert into public.template_types (label, kind, sort) values
  ('Auftragsvorlage', 'auftrag', 10),
  ('Veranstaltungsformular', 'dokument', 20),
  ('Checkliste', 'checkliste', 30),
  ('Wartungsvorlage', 'checkliste', 40),
  ('Reparaturvorlage', 'dokument', 50),
  ('Protokollvorlage', 'dokument', 60),
  ('Nachrichtenvorlage', 'nachricht', 70);

create table public.templates (
  id          uuid primary key default gen_random_uuid(),
  type_id     uuid not null references public.template_types(id),
  title       text not null check (length(title) between 2 and 120),
  description text not null default '' check (length(description) <= 500),
  scope       text not null check (scope in ('gemeinsam', 'privat')),
  owner_id    uuid references public.profiles(id) on delete set null,
  status      text not null check (status in ('wartet', 'freigegeben', 'abgelehnt')),
  review_note text check (length(review_note) <= 500),
  version     int not null default 1,
  content     jsonb not null default '{}'::jsonb,
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  approved_by uuid references public.profiles(id) on delete set null,
  approved_at timestamptz
);
create index templates_type_idx on public.templates (type_id);
create index templates_owner_idx on public.templates (owner_id);
create trigger templates_touch before update on public.templates for each row execute function public.touch_updated_at();

create table public.template_versions (
  id          uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.templates(id) on delete cascade,
  version     int not null,
  title       text not null,
  description text not null default '',
  content     jsonb not null,
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (template_id, version)
);

create table public.template_favorites (
  user_id     uuid not null references public.profiles(id) on delete cascade,
  template_id uuid not null references public.templates(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, template_id)
);

-- ===============================================================
-- Sichtbarkeit und Rechte
-- ===============================================================
create function public.can_see_template(t public.templates) returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.has_permission('templates.use') and (
       (t.scope = 'privat' and t.owner_id = auth.uid())
    or (t.scope = 'gemeinsam' and (
          public.has_permission('templates.approve')
       or t.owner_id = auth.uid()
       or (t.status = 'freigegeben' and t.archived_at is null))));
$$;

create function public.can_edit_template(t public.templates) returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.has_permission('templates.use') and (
       (t.scope = 'privat' and t.owner_id = auth.uid())
    or (t.scope = 'gemeinsam' and (
          public.has_permission('templates.approve')
       or (t.owner_id = auth.uid() and public.has_permission('templates.manage')))));
$$;

alter table public.template_types enable row level security;
alter table public.templates enable row level security;
alter table public.template_versions enable row level security;
alter table public.template_favorites enable row level security;

create policy template_types_read on public.template_types for select to authenticated
  using (public.has_permission('templates.use'));
create policy templates_read on public.templates for select to authenticated
  using (public.can_see_template(templates));
create policy template_versions_read on public.template_versions for select to authenticated
  using (exists (select 1 from public.templates t where t.id = template_id and public.can_edit_template(t)));
create policy template_favorites_read on public.template_favorites for select to authenticated
  using (user_id = auth.uid());

-- ===============================================================
-- Inhalt bereinigen (nur bekannte Felder, Grenzen serverseitig)
-- ===============================================================
create function public.template_clean_content(p_kind text, c jsonb) returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  v_check jsonb := '[]'::jsonb;
  v_items jsonb := '[]'::jsonb;
  v_out jsonb;
  e jsonb;
  t text;
  n int;
begin
  c := coalesce(c, '{}'::jsonb);
  -- Checkliste: höchstens 100 Punkte à 200 Zeichen
  if jsonb_typeof(c->'checklist') = 'array' then
    for t in select jsonb_array_elements_text(c->'checklist') limit 100 loop
      t := left(trim(t), 200);
      if t <> '' then v_check := v_check || to_jsonb(t); end if;
    end loop;
  end if;
  v_out := jsonb_build_object('checklist', v_check, 'body', left(coalesce(c->>'body', ''), 8000));
  if p_kind = 'auftrag' then
    if jsonb_typeof(c->'items') = 'array' then
      for e in select * from jsonb_array_elements(c->'items') limit 50 loop
        if coalesce(e->>'item_id', '') ~ '^[0-9a-f-]{36}$' then
          n := greatest(1, least(500, coalesce(nullif(e->>'qty', '')::int, 1)));
          v_items := v_items || jsonb_build_object('item_id', e->>'item_id', 'qty', n);
        end if;
      end loop;
    end if;
    v_out := v_out || jsonb_build_object(
      'items', v_items,
      'type_id', case when coalesce(c->>'type_id', '') ~ '^[0-9a-f-]{36}$' then c->>'type_id' else null end,
      'priority', case when c->>'priority' in ('niedrig', 'mittel', 'hoch', 'dringend') then c->>'priority' else 'mittel' end,
      'location', left(trim(coalesce(c->>'location', '')), 120),
      'client', left(trim(coalesce(c->>'client', '')), 120),
      'requirements', left(coalesce(c->>'requirements', ''), 4000),
      'setup_plan', left(coalesce(c->>'setup_plan', ''), 4000),
      'start_time', case when coalesce(c->>'start_time', '') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then c->>'start_time' else null end,
      'duration_min', greatest(15, least(1440, coalesce(nullif(c->>'duration_min', '')::int, 120))),
      'setup_min', greatest(0, least(720, coalesce(nullif(c->>'setup_min', '')::int, 0))),
      'teardown_min', greatest(0, least(720, coalesce(nullif(c->>'teardown_min', '')::int, 0))));
  end if;
  return v_out;
end;
$$;

-- ===============================================================
-- Speichern (neu oder ändern) – jede Speicherung ist eine Version
-- ===============================================================
create function public.template_save(p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  t public.templates;
  v_type public.template_types;
  v_scope text := coalesce(nullif(p->>'scope', ''), 'privat');
  v_title text := trim(coalesce(p->>'title', ''));
  v_desc text := left(trim(coalesce(p->>'description', '')), 500);
  v_status text;
  v_content jsonb;
  v_id uuid;
  v_approver boolean := public.has_permission('templates.approve');
begin
  if not public.has_permission('templates.use') then
    raise exception 'Keine Berechtigung (templates.use)' using errcode = '42501';
  end if;
  if v_scope not in ('gemeinsam', 'privat') then raise exception 'Ungültiger Bereich'; end if;
  if length(v_title) < 2 then raise exception 'Bitte einen Namen mit mindestens 2 Zeichen angeben'; end if;

  if p_id is null then
    select * into v_type from public.template_types where id = nullif(p->>'type_id', '')::uuid;
    if not found then raise exception 'Bitte eine Vorlagenart wählen'; end if;
    if v_scope = 'gemeinsam' and not (public.has_permission('templates.manage') or v_approver) then
      raise exception 'Keine Berechtigung für gemeinsame Vorlagen (templates.manage)' using errcode = '42501';
    end if;
    v_status := case when v_scope = 'privat' or v_approver then 'freigegeben' else 'wartet' end;
    v_content := public.template_clean_content(v_type.kind, p->'content');
    insert into public.templates (type_id, title, description, scope, owner_id, status, content, updated_by, approved_by, approved_at)
    values (v_type.id, v_title, v_desc, v_scope, auth.uid(), v_status, v_content, auth.uid(),
            case when v_status = 'freigegeben' and v_scope = 'gemeinsam' then auth.uid() end,
            case when v_status = 'freigegeben' and v_scope = 'gemeinsam' then now() end)
    returning * into t;
    perform public.write_audit('template.create', 'template', t.id::text, null,
      jsonb_build_object('titel', t.title, 'bereich', t.scope, 'status', t.status), '{}'::jsonb);
  else
    select * into t from public.templates where id = p_id for update;
    if not found then raise exception 'Vorlage nicht gefunden'; end if;
    if not public.can_edit_template(t) then raise exception 'Keine Berechtigung, diese Vorlage zu ändern' using errcode = '42501'; end if;
    if t.archived_at is not null then raise exception 'Archivierte Vorlagen zuerst wiederherstellen'; end if;
    select * into v_type from public.template_types where id = t.type_id;
    v_content := public.template_clean_content(v_type.kind, p->'content');
    -- Bereich bleibt; gemeinsame Änderungen ohne Freigaberecht müssen erneut freigegeben werden
    v_status := case when t.scope = 'privat' or v_approver then 'freigegeben' else 'wartet' end;
    update public.templates set
      title = v_title, description = v_desc, content = v_content, version = t.version + 1,
      status = v_status, review_note = null, updated_by = auth.uid(),
      approved_by = case when v_status = 'freigegeben' and t.scope = 'gemeinsam' then auth.uid() else approved_by end,
      approved_at = case when v_status = 'freigegeben' and t.scope = 'gemeinsam' then now() else approved_at end
    where id = p_id
    returning * into t;
    perform public.write_audit('template.update', 'template', t.id::text, null,
      jsonb_build_object('titel', t.title, 'version', t.version, 'status', t.status), '{}'::jsonb);
  end if;

  insert into public.template_versions (template_id, version, title, description, content, created_by)
  values (t.id, t.version, t.title, t.description, t.content, auth.uid());

  if t.scope = 'gemeinsam' and t.status = 'wartet' then
    perform public.notify(
      array(select pr.id from public.profiles pr where (pr.status = 'active' or pr.is_owner) and public.user_has_permission(pr.id, 'templates.approve')),
      'vorlage', 'Vorlage wartet auf Freigabe: ' || t.title, 'Version ' || t.version, '/vorlagen/' || t.id);
  end if;
  return t.id;
end;
$$;

-- Freigeben oder ablehnen
create function public.template_review(p_id uuid, p_ok boolean, p_note text) returns void
language plpgsql security definer set search_path = ''
as $$
declare t public.templates;
begin
  if not public.has_permission('templates.approve') then
    raise exception 'Keine Berechtigung (templates.approve)' using errcode = '42501';
  end if;
  update public.templates set
    status = case when p_ok then 'freigegeben' else 'abgelehnt' end,
    review_note = nullif(left(trim(coalesce(p_note, '')), 500), ''),
    approved_by = case when p_ok then auth.uid() else approved_by end,
    approved_at = case when p_ok then now() else approved_at end
  where id = p_id and scope = 'gemeinsam' and status = 'wartet'
  returning * into t;
  if not found then raise exception 'Diese Vorlage wartet nicht auf eine Freigabe'; end if;
  perform public.write_audit(case when p_ok then 'template.approve' else 'template.reject' end, 'template', p_id::text, null,
    jsonb_build_object('titel', t.title, 'version', t.version, 'hinweis', t.review_note), '{}'::jsonb);
  if t.owner_id is not null then
    perform public.notify(array[t.owner_id], 'vorlage',
      case when p_ok then 'Vorlage freigegeben: ' else 'Vorlage abgelehnt: ' end || t.title,
      coalesce(t.review_note, ''), '/vorlagen/' || t.id);
  end if;
end;
$$;

create function public.template_archive(p_id uuid, p_archive boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare t public.templates;
begin
  select * into t from public.templates where id = p_id;
  if not found then raise exception 'Vorlage nicht gefunden'; end if;
  if not public.can_edit_template(t) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  update public.templates set archived_at = case when p_archive then now() else null end where id = p_id;
  perform public.write_audit(case when p_archive then 'template.archive' else 'template.restore' end, 'template', p_id::text, null,
    jsonb_build_object('titel', t.title), '{}'::jsonb);
end;
$$;

-- Private Kopie einer sichtbaren Vorlage
create function public.template_copy(p_id uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare t public.templates;
begin
  select * into t from public.templates where id = p_id;
  if not found or not public.can_see_template(t) then raise exception 'Vorlage nicht gefunden'; end if;
  return public.template_save(null, jsonb_build_object(
    'type_id', t.type_id, 'title', left('Kopie: ' || t.title, 120), 'description', t.description,
    'scope', 'privat', 'content', t.content));
end;
$$;

create function public.template_restore_version(p_id uuid, p_version int) returns void
language plpgsql security definer set search_path = ''
as $$
declare v public.template_versions;
begin
  select * into v from public.template_versions where template_id = p_id and version = p_version;
  if not found then raise exception 'Version nicht gefunden'; end if;
  perform public.template_save(p_id, jsonb_build_object('title', v.title, 'description', v.description, 'content', v.content));
end;
$$;

create function public.template_favorite(p_id uuid, p_on boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare t public.templates;
begin
  select * into t from public.templates where id = p_id;
  if not found or not public.can_see_template(t) then raise exception 'Vorlage nicht gefunden'; end if;
  if p_on then
    insert into public.template_favorites (user_id, template_id) values (auth.uid(), p_id) on conflict do nothing;
  else
    delete from public.template_favorites where user_id = auth.uid() and template_id = p_id;
  end if;
end;
$$;

create function public.template_type_save(p_label text, p_kind text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if not public.has_permission('templates.approve') then
    raise exception 'Keine Berechtigung (templates.approve)' using errcode = '42501';
  end if;
  if p_kind not in ('auftrag', 'checkliste', 'nachricht', 'dokument') then raise exception 'Ungültige Verwendung'; end if;
  insert into public.template_types (label, kind, sort)
  values (trim(p_label), p_kind, coalesce((select max(sort) + 10 from public.template_types), 10))
  returning id into v_id;
  perform public.write_audit('template.type_create', 'template_type', v_id::text, null,
    jsonb_build_object('name', trim(p_label), 'verwendung', p_kind), '{}'::jsonb);
  return v_id;
exception when unique_violation then
  raise exception 'Diese Vorlagenart gibt es schon';
end;
$$;

-- ===============================================================
-- Vorlage aus einem Auftrag
-- ===============================================================
create function public.template_from_order(p_order uuid, p_title text, p_scope text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  o public.orders;
  v_type uuid;
  v_local timestamp;
begin
  select * into o from public.orders where id = p_order;
  if not found or not public.can_see_order(p_order) then raise exception 'Auftrag nicht gefunden'; end if;
  select id into v_type from public.template_types where kind = 'auftrag' order by sort limit 1;
  if v_type is null then raise exception 'Es gibt keine Vorlagenart für Aufträge'; end if;
  v_local := o.starts_at at time zone 'Europe/Berlin';
  return public.template_save(null, jsonb_build_object(
    'type_id', v_type,
    'title', coalesce(nullif(trim(p_title), ''), o.title),
    'description', 'Erstellt aus Auftrag ' || o.order_number,
    'scope', coalesce(nullif(p_scope, ''), 'privat'),
    'content', jsonb_build_object(
      'type_id', o.type_id, 'priority', o.priority, 'location', coalesce(o.location, ''), 'client', coalesce(o.client, ''),
      'body', o.description, 'requirements', o.requirements, 'setup_plan', o.setup_plan,
      'start_time', to_char(v_local, 'HH24:MI'),
      'duration_min', greatest(15, (extract(epoch from (o.ends_at - o.starts_at)) / 60)::int),
      'setup_min', coalesce((extract(epoch from (o.starts_at - o.setup_from)) / 60)::int, 0),
      'teardown_min', coalesce((extract(epoch from (o.teardown_until - o.ends_at)) / 60)::int, 0),
      'checklist', coalesce((select jsonb_agg(c.text order by c.sort) from public.order_checklist c where c.order_id = p_order), '[]'::jsonb),
      'items', coalesce((select jsonb_agg(jsonb_build_object('item_id', r.item_id, 'qty', r.quantity))
                           from public.reservations r where r.order_id = p_order and r.cancelled_at is null), '[]'::jsonb))));
end;
$$;

-- ===============================================================
-- Auftrag aus einer Vorlage: Auftrag + Checkliste + Reservierungen
-- p: { date: 'YYYY-MM-DD', start_time?: 'HH:MI', title?: text, location?: text }
-- Rückgabe: { order_id, notes: [...] } – Reservierungen, die nicht klappen, landen in notes.
-- ===============================================================
create function public.order_from_template(p_template uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  t public.templates;
  v_kind text;
  c jsonb;
  v_time text;
  v_start timestamptz;
  v_end timestamptz;
  v_order uuid;
  v_notes jsonb := '[]'::jsonb;
  v_text text;
  v_sort int := 0;
  e jsonb;
  v_name text;
begin
  select * into t from public.templates where id = p_template;
  if not found or not public.can_see_template(t) then raise exception 'Vorlage nicht gefunden'; end if;
  select kind into v_kind from public.template_types where id = t.type_id;
  if v_kind <> 'auftrag' then raise exception 'Das ist keine Auftragsvorlage'; end if;
  if t.status <> 'freigegeben' or t.archived_at is not null then raise exception 'Diese Vorlage ist nicht freigegeben'; end if;
  if coalesce(p->>'date', '') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Bitte ein Datum angeben'; end if;
  c := t.content;
  v_time := coalesce(nullif(p->>'start_time', ''), c->>'start_time');
  if v_time is null or v_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Bitte eine Uhrzeit angeben (die Vorlage hat keine)'; end if;
  v_start := ((p->>'date') || ' ' || v_time)::timestamp at time zone 'Europe/Berlin';
  if v_start < now() then raise exception 'Der Beginn liegt in der Vergangenheit'; end if;
  v_end := v_start + make_interval(mins => coalesce((c->>'duration_min')::int, 120));

  v_order := public.save_order(null, jsonb_build_object(
    'title', coalesce(nullif(trim(p->>'title'), ''), t.title),
    'type_id', c->>'type_id', 'priority', c->>'priority',
    'description', coalesce(c->>'body', ''), 'location', coalesce(nullif(trim(p->>'location'), ''), c->>'location'),
    'client', c->>'client', 'requirements', coalesce(c->>'requirements', ''), 'setup_plan', coalesce(c->>'setup_plan', ''),
    'starts_at', v_start, 'ends_at', v_end,
    'setup_from', case when coalesce((c->>'setup_min')::int, 0) > 0 then v_start - make_interval(mins => (c->>'setup_min')::int) end,
    'teardown_until', case when coalesce((c->>'teardown_min')::int, 0) > 0 then v_end + make_interval(mins => (c->>'teardown_min')::int) end));

  for v_text in select jsonb_array_elements_text(coalesce(c->'checklist', '[]'::jsonb)) loop
    v_sort := v_sort + 10;
    insert into public.order_checklist (order_id, text, sort) values (v_order, v_text, v_sort);
  end loop;

  for e in select * from jsonb_array_elements(coalesce(c->'items', '[]'::jsonb)) loop
    begin
      perform public.reserve_for_order(v_order, (e->>'item_id')::uuid, (e->>'qty')::int);
    exception when others then
      select name into v_name from public.items where id = (e->>'item_id')::uuid;
      v_notes := v_notes || to_jsonb(coalesce(v_name, 'Gerät') || ': ' || sqlerrm);
    end;
  end loop;

  perform public.log_order(v_order, 'from_template', jsonb_build_object('vorlage', t.title, 'version', t.version));
  return jsonb_build_object('order_id', v_order, 'notes', v_notes);
end;
$$;

-- Checklisten-Vorlage in einen bestehenden Auftrag übernehmen (Rechte wie checklist_add)
create function public.checklist_from_template(p_template uuid, p_order uuid) returns int
language plpgsql security definer set search_path = ''
as $$
declare t public.templates; v_text text; n int := 0;
begin
  select * into t from public.templates where id = p_template;
  if not found or not public.can_see_template(t) then raise exception 'Vorlage nicht gefunden'; end if;
  if t.status <> 'freigegeben' then raise exception 'Diese Vorlage ist nicht freigegeben'; end if;
  for v_text in select jsonb_array_elements_text(coalesce(t.content->'checklist', '[]'::jsonb)) loop
    perform public.checklist_add(p_order, v_text);
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Die Vorlage hat keine Checklistenpunkte'; end if;
  return n;
end;
$$;

-- Für AK Info: freigegebene Auftragsvorlagen nach Namen suchen (nur sichtbare)
create function public.find_order_templates(p_q text) returns table (id uuid, title text, start_time text, location text)
language sql stable security definer set search_path = ''
as $$
  select t.id, t.title, t.content->>'start_time', t.content->>'location'
    from public.templates t join public.template_types y on y.id = t.type_id
   where y.kind = 'auftrag' and t.status = 'freigegeben' and t.archived_at is null
     and public.can_see_template(t)
     and lower(t.title) like '%' || lower(trim(p_q)) || '%'
   order by length(t.title), t.title
   limit 5;
$$;

revoke all on function public.template_clean_content(text, jsonb) from public, anon;
revoke all on function public.can_see_template(public.templates) from anon;
revoke all on function public.can_edit_template(public.templates) from anon;
revoke all on function public.template_save(uuid, jsonb) from public, anon;
grant execute on function public.template_save(uuid, jsonb) to authenticated;
revoke all on function public.template_review(uuid, boolean, text) from public, anon;
grant execute on function public.template_review(uuid, boolean, text) to authenticated;
revoke all on function public.template_archive(uuid, boolean) from public, anon;
grant execute on function public.template_archive(uuid, boolean) to authenticated;
revoke all on function public.template_copy(uuid) from public, anon;
grant execute on function public.template_copy(uuid) to authenticated;
revoke all on function public.template_restore_version(uuid, int) from public, anon;
grant execute on function public.template_restore_version(uuid, int) to authenticated;
revoke all on function public.template_favorite(uuid, boolean) from public, anon;
grant execute on function public.template_favorite(uuid, boolean) to authenticated;
revoke all on function public.template_type_save(text, text) from public, anon;
grant execute on function public.template_type_save(text, text) to authenticated;
revoke all on function public.template_from_order(uuid, text, text) from public, anon;
grant execute on function public.template_from_order(uuid, text, text) to authenticated;
revoke all on function public.order_from_template(uuid, jsonb) from public, anon;
grant execute on function public.order_from_template(uuid, jsonb) to authenticated;
revoke all on function public.checklist_from_template(uuid, uuid) from public, anon;
grant execute on function public.checklist_from_template(uuid, uuid) to authenticated;
revoke all on function public.find_order_templates(text) from public, anon;
grant execute on function public.find_order_templates(text) to authenticated;

create or replace function public.health_check() returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('ok', true, 'db_time', now(), 'schema_version', '20261215000017');
$$;
