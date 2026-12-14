-- AK Technik Center – KI-Assistent „AK Info“ (vorgezogene Phase 8, Konzept §11)
-- Festlegungen: Google Gemini; immer nur eine Person gleichzeitig; Tageslimit 10 Anfragen,
-- Administratoren und Owner unbegrenzt; Sperre, wenn das Google-Kontingent erschöpft ist.

-- ---------------------------------------------------------------
-- Einstellungen (genau eine Zeile)
-- ---------------------------------------------------------------
create table public.ai_settings (
  id                   boolean primary key default true check (id),
  enabled              boolean not null default true,
  assistant_name       text not null default 'AK Info' check (length(assistant_name) between 2 and 40),
  model                text not null default 'gemini-2.5-flash' check (model ~ '^[a-z0-9.\-]{3,60}$'),
  daily_limit          int not null default 10 check (daily_limit between 0 and 10000),
  instructions         text not null default '' check (length(instructions) <= 4000),  -- eigene Anweisungen des Owners
  lock_minutes         int not null default 3 check (lock_minutes between 1 and 30),    -- Ein-Personen-Sperre
  quota_blocked_until  timestamptz,                                                    -- Google-Kontingent erschöpft
  quota_message        text,
  updated_by           uuid references public.profiles(id),
  updated_at           timestamptz not null default now()
);
insert into public.ai_settings (id) values (true);

-- Individuelle Tageslimits (null = Standard gilt)
create table public.ai_user_limits (
  user_id     uuid primary key references public.profiles(id) on delete cascade,
  daily_limit int check (daily_limit between 0 and 10000),   -- null = unbegrenzt
  updated_at  timestamptz not null default now()
);

-- Ein-Personen-Sperre (genau eine Zeile)
create table public.ai_lock (
  id         boolean primary key default true check (id),
  holder     uuid references public.profiles(id) on delete set null,
  expires_at timestamptz
);
insert into public.ai_lock (id) values (true);

-- Nutzung (Zählung für Limits und Kostenübersicht)
create table public.ai_usage (
  id             bigint generated always as identity primary key,
  user_id        uuid references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now(),
  model          text,
  input_tokens   int,
  output_tokens  int,
  ok             boolean,
  error          text
);
create index ai_usage_user_day_idx on public.ai_usage (user_id, created_at);

-- Gespräche und Nachrichten (Gesprächsverlauf)
create table public.ai_conversations (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  title      text not null default 'Neues Gespräch' check (length(title) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index ai_conversations_user_idx on public.ai_conversations (user_id, updated_at desc);

create table public.ai_messages (
  id              bigint generated always as identity primary key,
  conversation_id uuid not null references public.ai_conversations(id) on delete cascade,
  role            text not null check (role in ('user', 'model')),
  content         jsonb not null,    -- Gemini-„parts“ (Text, Funktionsaufrufe, -antworten)
  display         text,              -- Klartext für die Anzeige
  created_at      timestamptz not null default now()
);
create index ai_messages_conv_idx on public.ai_messages (conversation_id, id);

-- Vorgeschlagene und ausgeführte KI-Aktionen (Protokoll, Konzept §11.5)
create table public.ai_actions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles(id) on delete cascade,
  conversation_id uuid references public.ai_conversations(id) on delete set null,
  tool            text not null,
  args            jsonb not null,
  summary         text not null,
  status          text not null default 'vorgeschlagen' check (status in ('vorgeschlagen', 'ausgefuehrt', 'abgelehnt', 'fehlgeschlagen')),
  result          jsonb,
  created_at      timestamptz not null default now(),
  decided_at      timestamptz
);
create index ai_actions_user_idx on public.ai_actions (user_id, created_at desc);

-- ---------------------------------------------------------------
-- Rechte
-- ---------------------------------------------------------------
insert into public.permissions (key, label, category, description, phase, sort) values
  ('ai.manage', 'KI verwalten', 'KI', 'KI-Einstellungen, Limits und Protokoll', 8, 710);
-- ai.use besteht bereits (Admin, Mitarbeiter, Mitglied haben es); ai.manage nur Owner (immer) –
-- Administratoren bekommen es nicht automatisch.

-- Unbegrenzt: Owner und Rolle Administrator (Festlegung des Owners)
create function public.ai_unlimited(p_user uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select p.is_owner or r.key = 'admin' from public.profiles p left join public.roles r on r.id = p.role_id
                   where p.id = p_user), false);
$$;

create function public.ai_limit_for(p_user uuid) returns int
language sql stable security definer set search_path = ''
as $$
  select case
    when public.ai_unlimited(p_user) then null
    when exists (select 1 from public.ai_user_limits l where l.user_id = p_user)
      then (select l.daily_limit from public.ai_user_limits l where l.user_id = p_user)
    else (select daily_limit from public.ai_settings)
  end;
$$;

-- Anfragen heute (deutsche Zeit)
create function public.ai_used_today(p_user uuid) returns int
language sql stable security definer set search_path = ''
as $$
  select count(*)::int from public.ai_usage
   where user_id = p_user
     and created_at >= (date_trunc('day', now() at time zone 'Europe/Berlin') at time zone 'Europe/Berlin');
$$;

-- Status für die Oberfläche
create function public.ai_status() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare s public.ai_settings; l public.ai_lock; v_limit int; v_used int;
begin
  select * into s from public.ai_settings;
  select * into l from public.ai_lock;
  v_limit := public.ai_limit_for(auth.uid());
  v_used := public.ai_used_today(auth.uid());
  return jsonb_build_object(
    'enabled', s.enabled, 'name', s.assistant_name, 'allowed', public.has_permission('ai.use'),
    'limit', v_limit, 'used', v_used, 'remaining', case when v_limit is null then null else greatest(v_limit - v_used, 0) end,
    'busy', l.holder is not null and l.holder <> auth.uid() and l.expires_at > now(),
    'busy_until', case when l.holder is not null and l.holder <> auth.uid() and l.expires_at > now() then l.expires_at end,
    'quota_blocked', s.quota_blocked_until is not null and s.quota_blocked_until > now(),
    'quota_until', s.quota_blocked_until, 'quota_message', s.quota_message);
end;
$$;

-- Anfrage beginnen: prüft alles atomar, zählt sie und belegt die Sperre.
create function public.ai_begin_request() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare s public.ai_settings; l public.ai_lock; v_limit int; v_used int; v_id bigint;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  select * into s from public.ai_settings;
  if not s.enabled then raise exception 'AK Info ist derzeit ausgeschaltet.'; end if;
  if not public.has_permission('ai.use') then raise exception 'Keine Berechtigung (ai.use)' using errcode = '42501'; end if;
  if s.quota_blocked_until is not null and s.quota_blocked_until > now() then
    raise exception 'Das KI-Kontingent bei Google ist aufgebraucht. AK Info ist bis % Uhr gesperrt.',
      to_char(s.quota_blocked_until at time zone 'Europe/Berlin', 'DD.MM. HH24:MI');
  end if;

  select * into l from public.ai_lock for update;  -- serialisiert gleichzeitige Anfragen
  if l.holder is not null and l.holder <> auth.uid() and l.expires_at > now() then
    raise exception 'AK Info wird gerade von jemand anderem benutzt. Bitte versuche es um % Uhr erneut.',
      to_char(l.expires_at at time zone 'Europe/Berlin', 'HH24:MI');
  end if;

  v_limit := public.ai_limit_for(auth.uid());
  v_used := public.ai_used_today(auth.uid());
  if v_limit is not null and v_used >= v_limit then
    raise exception 'Dein Tageslimit von % KI-Anfragen ist erreicht. Morgen geht es weiter.', v_limit;
  end if;

  update public.ai_lock set holder = auth.uid(), expires_at = now() + make_interval(mins => s.lock_minutes);
  insert into public.ai_usage (user_id, model) values (auth.uid(), s.model) returning id into v_id;
  return jsonb_build_object('usage_id', v_id, 'model', s.model, 'name', s.assistant_name, 'instructions', s.instructions,
                            'remaining', case when v_limit is null then null else v_limit - v_used - 1 end);
end;
$$;

-- Anfrage abschließen (Tokens/Fehler festhalten; bei erschöpftem Kontingent sperren)
create function public.ai_finish_request(p_usage bigint, p_ok boolean, p_input int, p_output int, p_error text, p_quota_exhausted boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.ai_usage set ok = p_ok, input_tokens = p_input, output_tokens = p_output, error = left(p_error, 500)
   where id = p_usage and user_id = auth.uid();
  if p_quota_exhausted then
    update public.ai_settings set quota_blocked_until = now() + interval '1 hour',
           quota_message = 'Google meldet: Kontingent erschöpft (' || left(coalesce(p_error, ''), 200) || ')';
    insert into public.audit_log (actor_id, actor_type, action, entity_type, after_data)
    values (auth.uid(), 'system', 'ai.quota_exhausted', 'ai', jsonb_build_object('fehler', left(p_error, 200)));
  end if;
end;
$$;

-- Sperre freigeben (Chat geschlossen)
create function public.ai_release_lock() returns void
language sql security definer set search_path = ''
as $$ update public.ai_lock set holder = null, expires_at = null where holder = auth.uid(); $$;

-- Aktionen protokollieren
create function public.ai_propose_action(p_conversation uuid, p_tool text, p_args jsonb, p_summary text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if not public.has_permission('ai.use') then raise exception 'Keine Berechtigung (ai.use)' using errcode = '42501'; end if;
  insert into public.ai_actions (user_id, conversation_id, tool, args, summary)
  values (auth.uid(), p_conversation, p_tool, p_args, left(p_summary, 500)) returning id into v_id;
  return v_id;
end;
$$;

create function public.ai_decide_action(p_action uuid, p_status text, p_result jsonb) returns public.ai_actions
language plpgsql security definer set search_path = ''
as $$
declare a public.ai_actions;
begin
  if p_status not in ('ausgefuehrt', 'abgelehnt', 'fehlgeschlagen') then raise exception 'Ungültiger Status'; end if;
  update public.ai_actions set status = p_status, result = p_result, decided_at = now()
   where id = p_action and user_id = auth.uid() and status = 'vorgeschlagen'
  returning * into a;
  if not found then raise exception 'Aktion nicht gefunden oder bereits entschieden'; end if;
  insert into public.audit_log (actor_id, actor_type, action, entity_type, entity_id, after_data)
  values (auth.uid(), 'ai', 'ai.action_' || p_status, 'ai_action', p_action::text,
          jsonb_build_object('werkzeug', a.tool, 'zusammenfassung', a.summary, 'ergebnis', p_result));
  return a;
end;
$$;

-- Gespräche speichern
create function public.ai_save_message(p_conversation uuid, p_role text, p_content jsonb, p_display text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_conv uuid := p_conversation;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  if v_conv is null then
    insert into public.ai_conversations (user_id, title) values (auth.uid(), left(coalesce(nullif(trim(p_display), ''), 'Neues Gespräch'), 80))
    returning id into v_conv;
  elsif not exists (select 1 from public.ai_conversations where id = v_conv and user_id = auth.uid()) then
    raise exception 'Gespräch nicht gefunden';
  end if;
  insert into public.ai_messages (conversation_id, role, content, display) values (v_conv, p_role, p_content, left(p_display, 8000));
  update public.ai_conversations set updated_at = now() where id = v_conv;
  return v_conv;
end;
$$;

create function public.ai_delete_conversation(p_id uuid) returns void
language sql security definer set search_path = ''
as $$ delete from public.ai_conversations where id = p_id and user_id = auth.uid(); $$;

-- Owner-Steuerung (Konzept §11.7)
create function public.ai_save_settings(p_enabled boolean, p_name text, p_model text, p_daily_limit int, p_instructions text, p_lock_minutes int, p_clear_quota boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_before jsonb;
begin
  if not public.has_permission('ai.manage') then raise exception 'Keine Berechtigung (ai.manage)' using errcode = '42501'; end if;
  select to_jsonb(s) - 'updated_at' into v_before from public.ai_settings s;
  update public.ai_settings set enabled = p_enabled, assistant_name = trim(p_name), model = trim(p_model),
         daily_limit = p_daily_limit, instructions = coalesce(p_instructions, ''), lock_minutes = p_lock_minutes,
         quota_blocked_until = case when p_clear_quota then null else quota_blocked_until end,
         quota_message = case when p_clear_quota then null else quota_message end,
         updated_by = auth.uid(), updated_at = now();
  if p_clear_quota then update public.ai_lock set holder = null, expires_at = null; end if;
  perform public.write_audit('ai.settings', 'ai', null, v_before,
    jsonb_build_object('aktiv', p_enabled, 'name', trim(p_name), 'modell', trim(p_model), 'tageslimit', p_daily_limit, 'sperre_min', p_lock_minutes));
end;
$$;

create function public.ai_set_user_limit(p_user uuid, p_mode text, p_limit int) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_permission('ai.manage') then raise exception 'Keine Berechtigung (ai.manage)' using errcode = '42501'; end if;
  if p_mode = 'standard' then
    delete from public.ai_user_limits where user_id = p_user;
  elsif p_mode = 'unbegrenzt' then
    insert into public.ai_user_limits (user_id, daily_limit) values (p_user, null)
    on conflict (user_id) do update set daily_limit = null, updated_at = now();
  elsif p_mode = 'zahl' and p_limit between 0 and 10000 then
    insert into public.ai_user_limits (user_id, daily_limit) values (p_user, p_limit)
    on conflict (user_id) do update set daily_limit = excluded.daily_limit, updated_at = now();
  else
    raise exception 'Ungültige Angabe';
  end if;
  perform public.write_audit('ai.user_limit', 'profile', p_user::text, null, jsonb_build_object('art', p_mode, 'limit', p_limit));
end;
$$;

create function public.ai_force_release() returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_permission('ai.manage') then raise exception 'Keine Berechtigung (ai.manage)' using errcode = '42501'; end if;
  update public.ai_lock set holder = null, expires_at = null;
  perform public.write_audit('ai.lock_released', 'ai', null);
end;
$$;

-- ---------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------
alter table public.ai_settings enable row level security;
alter table public.ai_user_limits enable row level security;
alter table public.ai_lock enable row level security;
alter table public.ai_usage enable row level security;
alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;
alter table public.ai_actions enable row level security;

revoke all on public.ai_settings, public.ai_user_limits, public.ai_lock, public.ai_usage, public.ai_conversations,
  public.ai_messages, public.ai_actions from anon, authenticated;
grant select on public.ai_settings, public.ai_user_limits, public.ai_usage, public.ai_conversations,
  public.ai_messages, public.ai_actions to authenticated;

create policy "KI-Einstellungen lesen" on public.ai_settings for select to authenticated using (public.has_permission('ai.manage'));
create policy "KI-Limits lesen" on public.ai_user_limits for select to authenticated using (user_id = (select auth.uid()) or public.has_permission('ai.manage'));
create policy "KI-Nutzung lesen" on public.ai_usage for select to authenticated using (user_id = (select auth.uid()) or public.has_permission('ai.manage'));
create policy "Eigene Gespräche" on public.ai_conversations for select to authenticated using (user_id = (select auth.uid()));
create policy "Eigene Nachrichten" on public.ai_messages for select to authenticated
  using (exists (select 1 from public.ai_conversations c where c.id = conversation_id and c.user_id = (select auth.uid())));
create policy "KI-Aktionen lesen" on public.ai_actions for select to authenticated using (user_id = (select auth.uid()) or public.has_permission('ai.manage'));

do $$
declare f text;
begin
  foreach f in array array['public.ai_status()', 'public.ai_begin_request()',
    'public.ai_finish_request(bigint, boolean, int, int, text, boolean)', 'public.ai_release_lock()',
    'public.ai_propose_action(uuid, text, jsonb, text)', 'public.ai_decide_action(uuid, text, jsonb)',
    'public.ai_save_message(uuid, text, jsonb, text)', 'public.ai_delete_conversation(uuid)',
    'public.ai_save_settings(boolean, text, text, int, text, int, boolean)', 'public.ai_set_user_limit(uuid, text, int)',
    'public.ai_force_release()']
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public.ai_unlimited(uuid)', 'public.ai_limit_for(uuid)', 'public.ai_used_today(uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

create or replace function public.health_check()
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('ok', true, 'db_time', now(), 'schema_version', '20261214000008');
$$;
