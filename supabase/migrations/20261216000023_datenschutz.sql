-- Phase 10 (Teil 1): Datenschutz.
-- Eigene Daten exportieren, Löschung beantragen (Owner/Admin prüft, dann Anonymisierung),
-- Einwilligungen, Aufbewahrungsfristen mit nächtlicher Bereinigung.

-- ---------------------------------------------------------------
-- Protokolle bleiben unveränderlich – Löschen nur durch die Fristen-Funktion
-- (setzt ak.retention nur innerhalb ihrer eigenen Transaktion).
create or replace function public.prevent_log_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and current_setting('ak.retention', true) = 'on' then
    return old;
  end if;
  raise exception 'Protokolleinträge dürfen nicht geändert oder gelöscht werden';
end;
$$;

-- ---------------------------------------------------------------
-- Einwilligungen
create table public.privacy_consent_kinds (
  key         text primary key check (key ~ '^[a-z0-9_]{2,40}$'),
  label       text not null check (length(label) between 2 and 80),
  description text not null default '' check (length(description) <= 500),
  sort        int not null default 100,
  active      boolean not null default true
);
insert into public.privacy_consent_kinds (key, label, description, sort) values
  ('fotos', 'Fotos von Veranstaltungen', 'Fotos, auf denen ich zu sehen bin, dürfen in Aufträgen, Dateien und Berichten des AK Technik gespeichert werden.', 10),
  ('kontakt_extern', 'Kontakt für Auftraggeber', 'Mein Name darf Auftraggebern (z. B. Lehrkräften) als Ansprechperson für einen Auftrag genannt werden.', 20);

create table public.privacy_consents (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  kind       text not null references public.privacy_consent_kinds(key) on delete cascade,
  granted    boolean not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind)
);

-- Löschanträge
create table public.deletion_requests (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  reason      text not null default '' check (length(reason) <= 500),
  status      text not null default 'offen' check (status in ('offen', 'abgelehnt', 'ausgefuehrt', 'zurueckgezogen')),
  note        text check (length(note) <= 500),
  created_at  timestamptz not null default now(),
  decided_by  uuid references public.profiles(id) on delete set null,
  decided_at  timestamptz
);
create unique index deletion_requests_open on public.deletion_requests (user_id) where status = 'offen';

-- Dateien, die nach einer Anonymisierung noch aus dem Speicher entfernt werden müssen
create table public.privacy_purge (
  bucket     text not null,
  path       text not null,
  created_at timestamptz not null default now(),
  primary key (bucket, path)
);

-- Aufbewahrungsfristen
create table public.retention_rules (
  key         text primary key,
  label       text not null,
  description text not null default '',
  days        int not null check (days between 7 and 3650),
  enabled     boolean not null default true,
  sort        int not null default 100,
  updated_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now()
);
insert into public.retention_rules (key, label, description, days, sort) values
  ('badge_scans', 'Scanprotokoll der Ausweise', 'Einträge im Scanprotokoll werden nach dieser Zeit gelöscht.', 183, 10),
  ('notifications', 'Gelesene Benachrichtigungen', 'Gelesene Benachrichtigungen werden nach dieser Zeit gelöscht.', 90, 20),
  ('audit_log', 'Anmelde- und Änderungsprotokoll', 'Protokolleinträge (auch Fehlerprotokoll) werden nach dieser Zeit gelöscht.', 730, 30),
  ('alumni', 'Ehemalige Mitglieder', 'Persönliche Daten ehemaliger Mitglieder werden so lange nach dem Austritt anonymisiert.', 730, 40);

create table public.retention_runs (
  id      bigint generated always as identity primary key,
  ran_at  timestamptz not null default now(),
  ran_by  uuid references public.profiles(id) on delete set null,
  results jsonb not null
);

-- ---------------------------------------------------------------
-- Anonymisierung eines Kontos (intern). Aufträge, Inventar- und Aufgabenverlauf bleiben erhalten,
-- zeigen danach aber „Gelöschtes Mitglied“. Der Zugang wird dauerhaft gesperrt.
create function public.anonymize_user(p_user uuid, p_reason text) returns int
language plpgsql security definer set search_path = ''
as $$
declare v public.profiles; v_n int;
begin
  select * into v from public.profiles where id = p_user for update;
  if not found then raise exception 'Konto nicht gefunden'; end if;
  if v.is_owner then raise exception 'Das Owner-Konto kann nicht gelöscht werden'; end if;

  -- Dateien im Speicher vormerken (Löschen über die Speicher-Schnittstelle)
  insert into public.privacy_purge (bucket, path)
  select bucket_id, name from storage.objects
   where (bucket_id = 'avatars' and (storage.foldername(name))[1] = p_user::text)
      or (bucket_id = 'chat-files' and (storage.foldername(name))[2] = p_user::text)
      or (bucket_id = 'files' and name in (select fv.path from public.file_versions fv join public.files f on f.id = fv.file_id
                                             where f.scope = 'privat' and f.owner_id = p_user))
  on conflict do nothing;

  delete from public.files where scope = 'privat' and owner_id = p_user;
  delete from public.templates where scope = 'privat' and owner_id = p_user;
  update public.messages set body = '', attachment_path = null, attachment_name = null, attachment_mime = null,
         attachment_size = null, mentions = '{}', deleted_at = coalesce(deleted_at, now())
   where sender_id = p_user;
  delete from public.ai_conversations where user_id = p_user;
  delete from public.notifications where user_id = p_user;
  delete from public.notification_settings where user_id = p_user;
  delete from public.push_subscriptions where user_id = p_user;
  delete from public.file_favorites where user_id = p_user;
  delete from public.template_favorites where user_id = p_user;
  delete from public.conversation_members where user_id = p_user;
  delete from public.privacy_consents where user_id = p_user;
  delete from public.reminders where created_by = p_user and audience = 'ich';
  delete from public.badge_tokens where user_id = p_user;
  delete from public.badge_scans where user_id = p_user;
  delete from public.ai_user_limits where user_id = p_user;
  delete from public.file_quotas where user_id = p_user;
  delete from public.team_members where user_id = p_user;
  update public.badge_cards set status = 'gesperrt', status_reason = 'Konto gelöscht' where user_id = p_user and status in ('aktiv', 'verloren');

  update public.profiles set first_name = 'Gelöschtes', last_name = 'Mitglied', email = null, phone = null, phone_visible = false,
         class_level = null, class_label = null, graduation_year = null, area = null, avatar_path = null,
         membership_extended_until = null, status = 'blocked', hidden_from_member_list = true,
         exit_date = coalesce(exit_date, current_date)
   where id = p_user;

  -- Zugang entfernen: Anmeldedaten, Sitzungen, Passkeys/2FA
  delete from auth.sessions where user_id = p_user;
  delete from auth.identities where user_id = p_user;
  delete from auth.mfa_factors where user_id = p_user;
  update auth.users set email = p_user::text || '@geloescht.invalid', phone = null, encrypted_password = '',
         raw_user_meta_data = '{}'::jsonb, banned_until = 'infinity'
   where id = p_user;
  update public.profiles set email = null where id = p_user;

  select count(*) into v_n from public.privacy_purge;
  insert into public.audit_log (actor_id, actor_type, action, entity_type, entity_id, after_data)
  values (auth.uid(), case when auth.uid() is null then 'system' else 'user' end, 'privacy.anonymized', 'profile', p_user::text,
          jsonb_build_object('grund', left(coalesce(p_reason, ''), 200), 'mitgliedsnummer', v.member_number));
  return v_n;
end;
$$;
revoke all on function public.anonymize_user(uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------
-- Eigene Daten
create function public.my_data_export() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'Nicht angemeldet'; end if;
  return jsonb_build_object(
    'export_erstellt', now(),
    'hinweis', 'Alle im AK Technik Center gespeicherten Daten zu deinem Konto (Art. 15 DSGVO).',
    'profil', (select to_jsonb(p) - 'hidden_from_member_list' || jsonb_build_object('rolle', r.name)
                 from public.profiles p left join public.roles r on r.id = p.role_id where p.id = v_me),
    'einwilligungen', (select coalesce(jsonb_agg(jsonb_build_object('art', k.label, 'erteilt', c.granted, 'geaendert', c.updated_at)), '[]'::jsonb)
                         from public.privacy_consents c join public.privacy_consent_kinds k on k.key = c.kind where c.user_id = v_me),
    'loeschantraege', (select coalesce(jsonb_agg(jsonb_build_object('gestellt', created_at, 'status', status, 'grund', reason)), '[]'::jsonb)
                         from public.deletion_requests where user_id = v_me),
    'auftraege', (select coalesce(jsonb_agg(jsonb_build_object('nummer', o.order_number, 'titel', o.title, 'beginn', o.starts_at,
                                                             'rolle', case when o.lead_id = v_me then 'Verantwortlich' else 'Team' end,
                                                             'aufgabe', m.task, 'stunden', m.hours) order by o.starts_at), '[]'::jsonb)
                    from public.orders o left join public.order_members m on m.order_id = o.id and m.user_id = v_me
                   where o.lead_id = v_me or m.user_id = v_me),
    'aufgaben', (select coalesce(jsonb_agg(jsonb_build_object('nummer', t.task_number, 'titel', t.title, 'status', t.status,
                                                            'frist', t.due_at, 'freiwillig', a.volunteer) order by t.created_at), '[]'::jsonb)
                   from public.task_assignees a join public.tasks t on t.id = a.task_id where a.user_id = v_me),
    'zeiterfassung', (select coalesce(jsonb_agg(jsonb_build_object('tag', worked_on, 'minuten', minutes, 'notiz', note)), '[]'::jsonb)
                        from public.task_time where user_id = v_me),
    'kommentare', (select coalesce(jsonb_agg(jsonb_build_object('zeit', created_at, 'text', body)), '[]'::jsonb)
                     from public.task_comments where user_id = v_me),
    'nachrichten', (select coalesce(jsonb_agg(jsonb_build_object('zeit', m.created_at, 'chat', public.conversation_title(m.conversation_id, v_me),
                                                               'text', m.body, 'datei', m.attachment_name) order by m.created_at), '[]'::jsonb)
                      from (select * from public.messages where sender_id = v_me and deleted_at is null order by created_at desc limit 5000) m),
    'erinnerungen', (select coalesce(jsonb_agg(jsonb_build_object('titel', title, 'zeitpunkt', remind_at, 'empfaenger', audience)), '[]'::jsonb)
                       from public.reminders where created_by = v_me),
    'eigene_dateien', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'bereich', scope, 'groesse', size_bytes, 'erstellt', created_at)), '[]'::jsonb)
                         from public.files where (scope = 'privat' and owner_id = v_me) or created_by = v_me),
    'ausleihen', (select coalesce(jsonb_agg(jsonb_build_object('geraet', i.name, 'nummer', i.inventory_number, 'ausgeliehen', l.loaned_at,
                                                             'zurueck', l.returned_at)), '[]'::jsonb)
                    from public.loans l join public.items i on i.id = l.item_id where l.borrower_id = v_me),
    'ausweise', (select coalesce(jsonb_agg(jsonb_build_object('karte', card_number, 'status', status, 'ausgestellt', issued_at)), '[]'::jsonb)
                   from public.badge_cards where user_id = v_me),
    'ausweis_scans', (select coalesce(jsonb_agg(jsonb_build_object('zeit', scanned_at, 'gueltig', valid, 'grund', reason, 'art', method) order by scanned_at), '[]'::jsonb)
                        from public.badge_scans where user_id = v_me),
    'benachrichtigungen', (select coalesce(jsonb_agg(jsonb_build_object('zeit', created_at, 'titel', title, 'text', body, 'gelesen', read_at)), '[]'::jsonb)
                             from (select * from public.notifications where user_id = v_me order by created_at desc limit 500) n),
    'ki_gespraeche', (select coalesce(jsonb_agg(jsonb_build_object('titel', c.title, 'erstellt', c.created_at,
                        'nachrichten', (select coalesce(jsonb_agg(jsonb_build_object('rolle', m.role, 'text', m.display) order by m.id), '[]'::jsonb)
                                          from public.ai_messages m where m.conversation_id = c.id))), '[]'::jsonb)
                        from public.ai_conversations c where c.user_id = v_me),
    'push_geraete', (select count(*) from public.push_subscriptions where user_id = v_me),
    'protokoll_eigene_aktionen', (select coalesce(jsonb_agg(jsonb_build_object('zeit', occurred_at, 'aktion', action) order by occurred_at), '[]'::jsonb)
                                    from (select occurred_at, action from public.audit_log where actor_id = v_me order by occurred_at desc limit 2000) a));
end;
$$;
revoke all on function public.my_data_export() from public, anon;
grant execute on function public.my_data_export() to authenticated;

create function public.my_privacy() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'einwilligungen', (select coalesce(jsonb_agg(jsonb_build_object('key', k.key, 'label', k.label, 'description', k.description,
                         'granted', c.granted, 'updated_at', c.updated_at) order by k.sort, k.label), '[]'::jsonb)
                         from public.privacy_consent_kinds k
                         left join public.privacy_consents c on c.kind = k.key and c.user_id = auth.uid()
                        where k.active),
    'antrag', (select to_jsonb(d) - 'user_id' from public.deletion_requests d where d.user_id = auth.uid() order by created_at desc limit 1),
    'fristen', (select coalesce(jsonb_agg(jsonb_build_object('label', label, 'description', description, 'days', days, 'enabled', enabled) order by sort), '[]'::jsonb)
                  from public.retention_rules),
    'is_owner', (select is_owner from public.profiles where id = auth.uid()))
  where auth.uid() is not null;
$$;
revoke all on function public.my_privacy() from public, anon;
grant execute on function public.my_privacy() to authenticated;

create function public.set_consent(p_kind text, p_granted boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  if not exists (select 1 from public.privacy_consent_kinds where key = p_kind and active) then raise exception 'Unbekannte Einwilligung'; end if;
  insert into public.privacy_consents (user_id, kind, granted) values (auth.uid(), p_kind, p_granted)
  on conflict (user_id, kind) do update set granted = excluded.granted, updated_at = now();
  perform public.write_audit('privacy.consent', 'profile', auth.uid()::text, null,
    jsonb_build_object('art', p_kind, 'erteilt', p_granted), '{}'::jsonb);
end;
$$;
revoke all on function public.set_consent(text, boolean) from public, anon;
grant execute on function public.set_consent(text, boolean) to authenticated;

create function public.request_deletion(p_reason text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v public.profiles; v_id uuid;
begin
  select * into v from public.profiles where id = auth.uid();
  if not found then raise exception 'Nicht angemeldet'; end if;
  if v.is_owner then raise exception 'Das Owner-Konto kann nicht gelöscht werden. Übertrage die Owner-Rolle zuerst.'; end if;
  if exists (select 1 from public.deletion_requests where user_id = v.id and status = 'offen') then
    raise exception 'Du hast bereits einen offenen Löschantrag';
  end if;
  insert into public.deletion_requests (user_id, reason) values (v.id, left(trim(coalesce(p_reason, '')), 500)) returning id into v_id;
  perform public.write_audit('privacy.deletion_requested', 'profile', v.id::text, null, '{}'::jsonb, '{}'::jsonb);
  perform public.notify(array(select p.id from public.profiles p where (p.status = 'active' or p.is_owner)
                                and public.user_has_permission(p.id, 'users.manage')),
                        'system', 'Löschantrag: ' || trim(v.first_name || ' ' || v.last_name),
                        'Bitte im Bereich Datenschutz prüfen.', '/system/datenschutz');
  return v_id;
end;
$$;
revoke all on function public.request_deletion(text) from public, anon;
grant execute on function public.request_deletion(text) to authenticated;

create function public.withdraw_deletion() returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.deletion_requests set status = 'zurueckgezogen', decided_at = now()
   where user_id = auth.uid() and status = 'offen';
  if not found then raise exception 'Kein offener Löschantrag'; end if;
  perform public.write_audit('privacy.deletion_withdrawn', 'profile', auth.uid()::text, null, '{}'::jsonb, '{}'::jsonb);
end;
$$;
revoke all on function public.withdraw_deletion() from public, anon;
grant execute on function public.withdraw_deletion() to authenticated;

-- Antrag entscheiden (users.manage). Admin-Konten darf nur der Owner löschen.
create function public.decide_deletion(p_id uuid, p_approve boolean, p_note text) returns int
language plpgsql security definer set search_path = ''
as $$
declare d public.deletion_requests; v_role text; v_n int := 0;
begin
  if not public.has_permission('users.manage') then raise exception 'Keine Berechtigung (users.manage)' using errcode = '42501'; end if;
  select * into d from public.deletion_requests where id = p_id and status = 'offen' for update;
  if not found then raise exception 'Kein offener Antrag'; end if;
  if d.user_id = auth.uid() then raise exception 'Den eigenen Antrag muss jemand anderes entscheiden'; end if;
  select r.key into v_role from public.profiles p left join public.roles r on r.id = p.role_id where p.id = d.user_id;
  if v_role = 'admin' and not public.is_owner() then raise exception 'Konten von Admins löscht nur der Owner' using errcode = '42501'; end if;
  if not p_approve and length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Bitte eine Begründung für die Ablehnung angeben'; end if;
  update public.deletion_requests set status = case when p_approve then 'ausgefuehrt' else 'abgelehnt' end,
         note = nullif(left(trim(coalesce(p_note, '')), 500), ''), decided_by = auth.uid(), decided_at = now()
   where id = p_id;
  if p_approve then
    v_n := public.anonymize_user(d.user_id, 'Löschantrag');
  else
    perform public.notify(array[d.user_id], 'system', 'Löschantrag abgelehnt', left(trim(p_note), 300), '/profil/datenschutz');
    perform public.write_audit('privacy.deletion_rejected', 'profile', d.user_id::text, null,
      jsonb_build_object('begruendung', left(trim(p_note), 200)), '{}'::jsonb);
  end if;
  return v_n;
end;
$$;
revoke all on function public.decide_deletion(uuid, boolean, text) from public, anon;
grant execute on function public.decide_deletion(uuid, boolean, text) to authenticated;

-- Übersicht für Owner/Admins
create function public.privacy_admin_overview() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.has_permission('users.manage') then raise exception 'Keine Berechtigung (users.manage)' using errcode = '42501'; end if;
  return jsonb_build_object(
    'antraege', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', trim(p.first_name || ' ' || p.last_name),
                   'nummer', p.member_number, 'rolle', r.name, 'grund', d.reason, 'status', d.status, 'erstellt', d.created_at,
                   'entschieden', d.decided_at, 'notiz', d.note,
                   'von', (select trim(b.first_name || ' ' || b.last_name) from public.profiles b where b.id = d.decided_by))
                   order by (d.status = 'offen') desc, d.created_at desc), '[]'::jsonb)
                   from public.deletion_requests d join public.profiles p on p.id = d.user_id left join public.roles r on r.id = p.role_id),
    'arten', (select coalesce(jsonb_agg(to_jsonb(k) order by k.sort, k.label), '[]'::jsonb) from public.privacy_consent_kinds k),
    'einwilligungen', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', trim(p.first_name || ' ' || p.last_name),
                         'werte', (select coalesce(jsonb_object_agg(c.kind, c.granted), '{}'::jsonb) from public.privacy_consents c where c.user_id = p.id))
                         order by p.last_name, p.first_name), '[]'::jsonb)
                         from public.profiles p where p.status = 'active' and not p.hidden_from_member_list),
    'fristen', (select coalesce(jsonb_agg(to_jsonb(f) order by f.sort), '[]'::jsonb) from public.retention_rules f),
    'letzte_laeufe', (select coalesce(jsonb_agg(jsonb_build_object('zeit', x.ran_at, 'ergebnis', x.results,
                        'von', (select trim(b.first_name || ' ' || b.last_name) from public.profiles b where b.id = x.ran_by)) order by x.ran_at desc), '[]'::jsonb)
                        from (select * from public.retention_runs order by ran_at desc limit 10) x),
    'offene_dateien', (select count(*) from public.privacy_purge),
    'is_owner', public.is_owner());
end;
$$;
revoke all on function public.privacy_admin_overview() from public, anon;
grant execute on function public.privacy_admin_overview() to authenticated;

create function public.consent_kind_save(p_key text, p_label text, p_description text, p_active boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_owner() then raise exception 'Einwilligungsarten legt der Owner fest' using errcode = '42501'; end if;
  insert into public.privacy_consent_kinds (key, label, description, active, sort)
  values (lower(trim(p_key)), trim(p_label), left(trim(coalesce(p_description, '')), 500), coalesce(p_active, true),
          coalesce((select max(sort) + 10 from public.privacy_consent_kinds), 10))
  on conflict (key) do update set label = excluded.label, description = excluded.description, active = excluded.active;
  perform public.write_audit('privacy.consent_kind', 'consent_kind', lower(trim(p_key)), null,
    jsonb_build_object('bezeichnung', trim(p_label), 'aktiv', p_active), '{}'::jsonb);
end;
$$;
revoke all on function public.consent_kind_save(text, text, text, boolean) from public, anon;
grant execute on function public.consent_kind_save(text, text, text, boolean) to authenticated;

create function public.retention_rule_save(p_key text, p_days int, p_enabled boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_owner() then raise exception 'Fristen legt der Owner fest' using errcode = '42501'; end if;
  if p_days is null or p_days < 7 or p_days > 3650 then raise exception 'Bitte 7 bis 3650 Tage angeben'; end if;
  update public.retention_rules set days = p_days, enabled = p_enabled, updated_by = auth.uid(), updated_at = now() where key = p_key;
  if not found then raise exception 'Unbekannte Frist'; end if;
  perform public.write_audit('privacy.retention_rule', 'retention_rule', p_key, null,
    jsonb_build_object('tage', p_days, 'aktiv', p_enabled), '{}'::jsonb);
end;
$$;
revoke all on function public.retention_rule_save(text, int, boolean) from public, anon;
grant execute on function public.retention_rule_save(text, int, boolean) to authenticated;

-- Fristen anwenden (nächtlich per Zeitplan oder vom Owner von Hand)
create function public.apply_retention_internal(p_by uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r public.retention_rules; v_res jsonb := '{}'::jsonb; v_n int; u record; v_total int;
begin
  for r in select * from public.retention_rules where enabled order by sort loop
    v_n := 0;
    if r.key = 'badge_scans' then
      delete from public.badge_scans where scanned_at < now() - make_interval(days => r.days);
      get diagnostics v_n = row_count;
    elsif r.key = 'notifications' then
      delete from public.notifications where read_at is not null and created_at < now() - make_interval(days => r.days);
      get diagnostics v_n = row_count;
    elsif r.key = 'audit_log' then
      perform set_config('ak.retention', 'on', true);
      delete from public.audit_log where occurred_at < now() - make_interval(days => r.days);
      get diagnostics v_n = row_count;
      delete from public.error_log where occurred_at < now() - make_interval(days => r.days);
      get diagnostics v_total = row_count;
      v_n := v_n + v_total;
      perform set_config('ak.retention', 'off', true);
    elsif r.key = 'alumni' then
      for u in select id from public.profiles
                where status = 'alumni' and not is_owner and exit_date < current_date - r.days
                  and not (first_name = 'Gelöschtes' and last_name = 'Mitglied') loop
        perform public.anonymize_user(u.id, 'Aufbewahrungsfrist abgelaufen');
        v_n := v_n + 1;
      end loop;
    end if;
    v_res := v_res || jsonb_build_object(r.key, v_n);
  end loop;
  insert into public.retention_runs (ran_by, results) values (p_by, v_res);
  delete from public.retention_runs where ran_at < now() - interval '1 year';
  return v_res;
end;
$$;
revoke all on function public.apply_retention_internal(uuid) from public, anon, authenticated;

create function public.run_retention() returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_owner() then raise exception 'Nur der Owner kann die Bereinigung von Hand starten' using errcode = '42501'; end if;
  return public.apply_retention_internal(auth.uid());
end;
$$;
revoke all on function public.run_retention() from public, anon;
grant execute on function public.run_retention() to authenticated;

select cron.schedule('ak-datenschutz', '17 2 * * *', $$select public.apply_retention_internal(null)$$);

-- Nach dem Löschen aus dem Speicher die Vormerkung entfernen
create function public.privacy_purge_list() returns table (bucket text, path text)
language sql stable security definer set search_path = ''
as $$ select bucket, path from public.privacy_purge where public.has_permission('users.manage') order by created_at limit 500; $$;
revoke all on function public.privacy_purge_list() from public, anon;
grant execute on function public.privacy_purge_list() to authenticated;

create function public.privacy_purge_done(p_bucket text, p_paths text[]) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_permission('users.manage') then raise exception 'Keine Berechtigung (users.manage)' using errcode = '42501'; end if;
  delete from public.privacy_purge where bucket = p_bucket and path = any(p_paths)
     and not exists (select 1 from storage.objects o where o.bucket_id = p_bucket and o.name = privacy_purge.path);
end;
$$;
revoke all on function public.privacy_purge_done(text, text[]) from public, anon;
grant execute on function public.privacy_purge_done(text, text[]) to authenticated;

create policy "Datenschutz-Löschung" on storage.objects for delete to authenticated
  using (public.has_permission('users.manage')
         and exists (select 1 from public.privacy_purge p where p.bucket = bucket_id and p.path = name));

-- Zugriffsschutz der neuen Tabellen (Lesen nur über die Funktionen oben)
alter table public.privacy_consent_kinds enable row level security;
alter table public.privacy_consents enable row level security;
alter table public.deletion_requests enable row level security;
alter table public.privacy_purge enable row level security;
alter table public.retention_rules enable row level security;
alter table public.retention_runs enable row level security;
revoke all on public.privacy_consent_kinds, public.privacy_consents, public.deletion_requests,
              public.privacy_purge, public.retention_rules, public.retention_runs from anon, authenticated;

create or replace function public.health_check() returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('ok', true, 'db_time', now(), 'schema_version', '20261216000023');
$$;
