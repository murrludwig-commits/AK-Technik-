-- AK Technik Center – Phase 0: Fundament
-- Zentrales Änderungsprotokoll, Fehlerprotokoll und Systemprüfung.

-- ---------------------------------------------------------------
-- Änderungsprotokoll (Konzept §12.6, Regel 5)
-- Nur anhängen: Einträge können weder geändert noch gelöscht werden.
-- ---------------------------------------------------------------
create table public.audit_log (
  id           bigint generated always as identity primary key,
  occurred_at  timestamptz not null default now(),
  actor_id     uuid,                                   -- Benutzer (ab Phase 1 auth.users)
  actor_type   text not null default 'user'
               check (actor_type in ('user', 'ai', 'system')),
  action       text not null,                          -- z. B. 'inventory.item.update'
  entity_type  text,
  entity_id    text,
  before_data  jsonb,
  after_data   jsonb,
  meta         jsonb not null default '{}'::jsonb
);

create index audit_log_occurred_at_idx on public.audit_log (occurred_at desc);
create index audit_log_entity_idx on public.audit_log (entity_type, entity_id);
create index audit_log_actor_idx on public.audit_log (actor_id);

-- ---------------------------------------------------------------
-- Fehlerprotokoll (Konzept §12.6)
-- ---------------------------------------------------------------
create table public.error_log (
  id           bigint generated always as identity primary key,
  occurred_at  timestamptz not null default now(),
  source       text not null,                          -- z. B. 'web', 'edge-function'
  message      text not null,
  details      jsonb not null default '{}'::jsonb
);

create index error_log_occurred_at_idx on public.error_log (occurred_at desc);

-- Row Level Security: ohne Richtlinien hat niemand außer dem Server
-- (service_role) Zugriff. Leserechte für Owner/Admins folgen in Phase 1.
alter table public.audit_log enable row level security;
alter table public.error_log enable row level security;

revoke all on public.audit_log from anon, authenticated;
revoke all on public.error_log from anon, authenticated;

-- Protokolle sind unveränderlich.
create function public.prevent_log_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Protokolleinträge dürfen nicht geändert oder gelöscht werden';
end;
$$;

create trigger audit_log_immutable
  before update or delete on public.audit_log
  for each row execute function public.prevent_log_mutation();

create trigger error_log_immutable
  before update or delete on public.error_log
  for each row execute function public.prevent_log_mutation();

-- ---------------------------------------------------------------
-- Systemprüfung für die Statusseite (Konzept §13.4)
-- Gibt nur unkritische Werte zurück, darf daher öffentlich aufrufbar sein.
-- ---------------------------------------------------------------
create function public.health_check()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'ok', true,
    'db_time', now(),
    'schema_version', '20261214000001'
  );
$$;

revoke all on function public.health_check() from public;
grant execute on function public.health_check() to anon, authenticated;
