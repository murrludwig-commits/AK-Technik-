-- AK Technik Center – Phase 5: Chat und Benachrichtigungen (Konzept §6.1–6.3)
-- Lesen über RLS, Schreiben nur über geprüfte Funktionen. UPDATE/DELETE immer mit WHERE.

insert into public.permissions (key, label, category, description, phase, sort) values
  ('chat.use', 'Chat verwenden', 'Kommunikation', 'Chats lesen und schreiben, Dateien und Sprachnachrichten senden', 5, 390);
update public.permissions set description = 'Fremde Nachrichten löschen, Systemmitteilungen an alle senden'
 where key = 'messages.manage';

insert into public.role_permissions (role_id, permission_key)
select r.id, 'chat.use' from public.roles r where r.key in ('admin', 'mitarbeiter', 'mitglied');

-- Recht eines beliebigen Benutzers (für Empfängerlisten). Nur intern nutzbar.
create function public.user_has_permission(p_user uuid, p_key text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select case
      when pr.is_owner then true
      when pr.status <> 'active' then false
      else coalesce(
        (select o.granted from public.user_permission_overrides o
          where o.user_id = pr.id and o.permission_key = p_key
            and (o.expires_at is null or o.expires_at > now())),
        exists (select 1 from public.role_permissions rp
                 where rp.role_id = pr.role_id and rp.permission_key = p_key))
    end
    from public.profiles pr where pr.id = p_user
  ), false);
$$;
revoke all on function public.user_has_permission(uuid, text) from public, anon, authenticated;

-- ===============================================================
-- Tabellen
-- ===============================================================
create table public.conversations (
  id              uuid primary key default gen_random_uuid(),
  kind            text not null check (kind in ('zentral', 'einzel', 'gruppe', 'klasse', 'team', 'auftrag')),
  title           text not null default '' check (length(title) <= 80),
  team_id         uuid unique references public.teams(id) on delete cascade,
  order_id        uuid unique references public.orders(id) on delete cascade,
  class_key       text unique check (length(class_key) <= 20),
  direct_key      text unique,           -- „uuid1:uuid2“ (sortiert) für Einzelchats
  created_by      uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  last_message_at timestamptz
);
create unique index conversations_single_central on public.conversations ((true)) where kind = 'zentral';
insert into public.conversations (kind, title) values ('zentral', 'AK-Technik-Chat');

-- Mitgliedschaft (Einzel/Gruppe) und Lesestand (alle Arten).
create table public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id         uuid not null references public.profiles(id) on delete cascade,
  explicit        boolean not null default false,   -- echtes Mitglied (Einzel-/Gruppenchat)
  is_admin        boolean not null default false,
  muted           boolean not null default false,
  last_read_at    timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
create index conversation_members_user_idx on public.conversation_members (user_id);

create table public.messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id       uuid references public.profiles(id) on delete set null,
  body            text not null default '' check (length(body) <= 4000),
  reply_to        uuid references public.messages(id) on delete set null,
  attachment_path text,
  attachment_name text check (length(attachment_name) <= 200),
  attachment_mime text check (length(attachment_mime) <= 100),
  attachment_size int check (attachment_size between 0 and 26214400),
  mentions        uuid[] not null default '{}',
  created_at      timestamptz not null default now(),
  edited_at       timestamptz,
  deleted_at      timestamptz
);
create index messages_conv_idx on public.messages (conversation_id, created_at desc);

create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  kind       text not null,
  title      text not null check (length(title) <= 160),
  body       text not null default '' check (length(body) <= 500),
  link       text check (length(link) <= 300),
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

create table public.notification_settings (
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind    text not null,
  enabled boolean not null,
  primary key (user_id, kind)
);

-- Arten, die jede Person einzeln abschalten kann (Konzept §6.3).
create table public.notification_kinds (
  key   text primary key,
  label text not null,
  sort  int not null
);
insert into public.notification_kinds values
  ('nachricht',         'Neue Nachrichten', 10),
  ('erwaehnung',        'Erwähnungen (@Name)', 20),
  ('auftrag_neu',       'Neue Aufträge', 30),
  ('auftrag_aenderung', 'Änderungen an meinen Aufträgen', 40),
  ('aufgabe',           'Aufgaben (zugewiesen, abgenommen)', 50),
  ('termin',            'Termin-Einladungen', 60),
  ('inventar',          'Inventar: Gerät defekt oder vermisst', 70),
  ('mitglied_neu',      'Neue Mitglieder warten auf Freigabe', 80),
  ('system',            'System- und Owner-Mitteilungen', 90);

-- ===============================================================
-- Hilfsfunktionen
-- ===============================================================
create function public.class_key_of(p_user uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select case when class_level is null then null else class_level::text || lower(coalesce(class_label, '')) end
    from public.profiles where id = p_user;
$$;
revoke all on function public.class_key_of(uuid) from public, anon, authenticated;

-- Darf p_user die Unterhaltung sehen und schreiben?
create function public.user_can_access_conversation(p_user uuid, p_conv uuid) returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare c public.conversations;
begin
  if p_user is null or not public.user_has_permission(p_user, 'chat.use') then return false; end if;
  select * into c from public.conversations where id = p_conv;
  if not found then return false; end if;
  return case c.kind
    when 'zentral' then true
    when 'einzel' then exists (select 1 from public.conversation_members m where m.conversation_id = p_conv and m.user_id = p_user and m.explicit)
    when 'gruppe' then exists (select 1 from public.conversation_members m where m.conversation_id = p_conv and m.user_id = p_user and m.explicit)
    when 'klasse' then coalesce(c.class_key = public.class_key_of(p_user), false)
    when 'team' then exists (select 1 from public.team_members t where t.team_id = c.team_id and t.user_id = p_user)
                     or public.user_has_permission(p_user, 'tasks.manage')
    when 'auftrag' then exists (select 1 from public.orders o where o.id = c.order_id and o.lead_id = p_user)
                     or exists (select 1 from public.order_members om where om.order_id = c.order_id and om.user_id = p_user)
                     or public.user_has_permission(p_user, 'orders.edit')
    else false end;
end;
$$;
revoke all on function public.user_can_access_conversation(uuid, uuid) from public, anon, authenticated;

create function public.can_access_conversation(p_conv uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select public.user_can_access_conversation(auth.uid(), p_conv); $$;

-- Alle Personen, die eine Unterhaltung lesen dürfen.
create function public.conversation_participants(p_conv uuid) returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select p.id from public.profiles p
   where (p.status = 'active' or p.is_owner) and public.user_can_access_conversation(p.id, p_conv);
$$;
revoke all on function public.conversation_participants(uuid) from public, anon, authenticated;

-- Anzeigename einer Unterhaltung aus Sicht von p_user.
create function public.conversation_title(p_conv uuid, p_user uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select case c.kind
    when 'einzel' then coalesce((select trim(p.first_name || ' ' || p.last_name) from public.conversation_members m
                                   join public.profiles p on p.id = m.user_id
                                  where m.conversation_id = c.id and m.explicit and m.user_id <> p_user limit 1), 'Einzelchat')
    when 'team' then 'Team ' || coalesce((select name from public.teams where id = c.team_id), '')
    when 'auftrag' then coalesce((select order_number || ' · ' || title from public.orders where id = c.order_id), 'Auftragschat')
    when 'klasse' then 'Klasse ' || c.class_key
    else c.title end
  from public.conversations c where c.id = p_conv;
$$;
revoke all on function public.conversation_title(uuid, uuid) from public, anon, authenticated;

-- Benachrichtigung anlegen – beachtet die Einstellungen; nie an die auslösende Person.
create function public.notify(p_users uuid[], p_kind text, p_title text, p_body text, p_link text) returns int
language plpgsql security definer set search_path = ''
as $$
declare v_n int;
begin
  insert into public.notifications (user_id, kind, title, body, link)
  select u, p_kind, left(p_title, 160), left(coalesce(p_body, ''), 500), p_link
    from (select distinct unnest(p_users) u) x
    join public.profiles p on p.id = x.u and (p.status = 'active' or p.is_owner)
   where u is distinct from auth.uid()
     and coalesce((select s.enabled from public.notification_settings s where s.user_id = u and s.kind = p_kind), true);
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.notify(uuid[], text, text, text, text) from public, anon, authenticated;

-- ===============================================================
-- Chat-Funktionen
-- ===============================================================
create function public.assert_chat() returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.has_permission('chat.use') then raise exception 'Keine Berechtigung: chat.use'; end if;
end;
$$;

create function public.chat_open_direct(p_user uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_key text; v_id uuid;
begin
  perform public.assert_chat();
  if p_user = auth.uid() then raise exception 'Mit dir selbst kannst du keinen Chat öffnen'; end if;
  if not public.user_has_permission(p_user, 'chat.use') then raise exception 'Diese Person kann den Chat nicht verwenden'; end if;
  v_key := least(auth.uid()::text, p_user::text) || ':' || greatest(auth.uid()::text, p_user::text);
  select id into v_id from public.conversations where direct_key = v_key;
  if v_id is null then
    insert into public.conversations (kind, direct_key, created_by) values ('einzel', v_key, auth.uid()) returning id into v_id;
    insert into public.conversation_members (conversation_id, user_id, explicit) values (v_id, auth.uid(), true), (v_id, p_user, true);
  end if;
  return v_id;
end;
$$;

create function public.chat_create_group(p_title text, p_members uuid[]) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_title text := trim(coalesce(p_title, ''));
begin
  perform public.assert_chat();
  if length(v_title) < 2 or length(v_title) > 80 then raise exception 'Der Gruppenname braucht 2 bis 80 Zeichen'; end if;
  insert into public.conversations (kind, title, created_by) values ('gruppe', v_title, auth.uid()) returning id into v_id;
  insert into public.conversation_members (conversation_id, user_id, explicit, is_admin) values (v_id, auth.uid(), true, true);
  insert into public.conversation_members (conversation_id, user_id, explicit)
  select v_id, u, true from (select distinct unnest(coalesce(p_members, '{}')) u) x
   where u <> auth.uid() and public.user_has_permission(u, 'chat.use')
  on conflict do nothing;
  perform public.notify(array(select user_id from public.conversation_members where conversation_id = v_id),
                        'nachricht', 'Neue Gruppe: ' || v_title, 'Du wurdest zur Gruppe hinzugefügt.', '/chat/' || v_id);
  return v_id;
end;
$$;

create function public.chat_group_member(p_conv uuid, p_user uuid, p_remove boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare c public.conversations;
begin
  perform public.assert_chat();
  select * into c from public.conversations where id = p_conv;
  if not found or c.kind <> 'gruppe' then raise exception 'Nur in Gruppenchats möglich'; end if;
  -- Verlassen darf jede/r selbst; sonst nur Gruppen-Admins oder messages.manage.
  if not (p_remove and p_user = auth.uid())
     and not exists (select 1 from public.conversation_members where conversation_id = p_conv and user_id = auth.uid() and explicit and is_admin)
     and not public.has_permission('messages.manage') then
    raise exception 'Nur Gruppen-Admins können Mitglieder ändern';
  end if;
  if p_remove then
    delete from public.conversation_members where conversation_id = p_conv and user_id = p_user;
  else
    if not public.user_has_permission(p_user, 'chat.use') then raise exception 'Diese Person kann den Chat nicht verwenden'; end if;
    insert into public.conversation_members (conversation_id, user_id, explicit) values (p_conv, p_user, true)
    on conflict (conversation_id, user_id) do update set explicit = true;
    perform public.notify(array[p_user], 'nachricht', 'Neue Gruppe: ' || c.title, 'Du wurdest zur Gruppe hinzugefügt.', '/chat/' || p_conv);
  end if;
end;
$$;

-- Team-, Auftrags- und Klassenchat werden bei Bedarf angelegt.
create function public.chat_for(p_kind text, p_ref uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_class text;
begin
  perform public.assert_chat();
  if p_kind = 'zentral' then
    select id into v_id from public.conversations where kind = 'zentral';
  elsif p_kind = 'team' then
    if not exists (select 1 from public.teams where id = p_ref) then raise exception 'Team nicht gefunden'; end if;
    select id into v_id from public.conversations where team_id = p_ref;
    if v_id is null then
      insert into public.conversations (kind, team_id, created_by) values ('team', p_ref, auth.uid())
      on conflict (team_id) do nothing returning id into v_id;
      if v_id is null then select id into v_id from public.conversations where team_id = p_ref; end if;
    end if;
  elsif p_kind = 'auftrag' then
    if not exists (select 1 from public.orders where id = p_ref) then raise exception 'Auftrag nicht gefunden'; end if;
    select id into v_id from public.conversations where order_id = p_ref;
    if v_id is null then
      insert into public.conversations (kind, order_id, created_by) values ('auftrag', p_ref, auth.uid())
      on conflict (order_id) do nothing returning id into v_id;
      if v_id is null then select id into v_id from public.conversations where order_id = p_ref; end if;
    end if;
  elsif p_kind = 'klasse' then
    v_class := public.class_key_of(auth.uid());
    if v_class is null then raise exception 'In deinem Profil ist keine Klasse eingetragen'; end if;
    select id into v_id from public.conversations where class_key = v_class;
    if v_id is null then
      insert into public.conversations (kind, class_key, created_by) values ('klasse', v_class, auth.uid())
      on conflict (class_key) do nothing returning id into v_id;
      if v_id is null then select id into v_id from public.conversations where class_key = v_class; end if;
    end if;
  else
    raise exception 'Unbekannte Chat-Art';
  end if;
  if not public.can_access_conversation(v_id) then raise exception 'Kein Zugriff auf diesen Chat'; end if;
  return v_id;
end;
$$;

create function public.chat_send(p_conv uuid, p_body text, p_reply_to uuid, p_attachment jsonb) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid; v_body text := trim(coalesce(p_body, '')); v_path text; v_mentions uuid[];
  v_sender text; c public.conversations; v_title text;
begin
  perform public.assert_chat();
  if not public.can_access_conversation(p_conv) then raise exception 'Kein Zugriff auf diesen Chat'; end if;
  select * into c from public.conversations where id = p_conv;
  v_path := nullif(p_attachment ->> 'path', '');
  if v_path is not null and v_path !~ ('^' || p_conv::text || '/[0-9a-f-]{36}/[^/]{1,200}$') then
    raise exception 'Ungültiger Dateipfad';
  end if;
  if v_body = '' and v_path is null then raise exception 'Leere Nachricht'; end if;
  if length(v_body) > 4000 then raise exception 'Die Nachricht ist zu lang (max. 4000 Zeichen)'; end if;
  if p_reply_to is not null and not exists (select 1 from public.messages where id = p_reply_to and conversation_id = p_conv) then
    raise exception 'Zitierte Nachricht nicht gefunden';
  end if;

  -- Erwähnungen: „@Vorname Nachname“ von Personen, die den Chat lesen dürfen.
  select coalesce(array_agg(p.id), '{}') into v_mentions from public.profiles p
   where (p.status = 'active' or p.is_owner) and p.id <> auth.uid() and trim(p.first_name || ' ' || p.last_name) <> ''
     and position(lower('@' || trim(p.first_name || ' ' || p.last_name)) in lower(v_body)) > 0
     and public.user_can_access_conversation(p.id, p_conv);

  insert into public.messages (conversation_id, sender_id, body, reply_to, attachment_path, attachment_name, attachment_mime, attachment_size, mentions)
  values (p_conv, auth.uid(), v_body, p_reply_to, v_path,
          case when v_path is null then null else left(coalesce(p_attachment ->> 'name', 'Datei'), 200) end,
          case when v_path is null then null else left(coalesce(p_attachment ->> 'mime', ''), 100) end,
          case when v_path is null then null else least(greatest(coalesce((p_attachment ->> 'size')::int, 0), 0), 26214400) end,
          v_mentions)
  returning id into v_id;
  update public.conversations set last_message_at = now() where id = p_conv;
  insert into public.conversation_members (conversation_id, user_id, last_read_at) values (p_conv, auth.uid(), now())
  on conflict (conversation_id, user_id) do update set last_read_at = now();

  select trim(first_name || ' ' || last_name) into v_sender from public.profiles where id = auth.uid();
  v_title := public.conversation_title(p_conv, auth.uid());

  if coalesce(array_length(v_mentions, 1), 0) > 0 then
    perform public.notify(v_mentions, 'erwaehnung', v_sender || ' hat dich erwähnt',
                          v_title || ': ' || left(v_body, 200), '/chat/' || p_conv);
  end if;

  -- Neue Nachricht: im zentralen Chat nur Erwähnungen (sonst zu viele Meldungen).
  if c.kind <> 'zentral' then
    -- Eine ungelesene Meldung pro Chat wird aktualisiert statt vervielfacht.
    update public.notifications n
       set title = 'Neue Nachrichten: ' || public.conversation_title(p_conv, n.user_id),
           body = left(v_sender || ': ' || case when v_body = '' then '📎 Datei' else v_body end, 500),
           created_at = now()
     where n.kind = 'nachricht' and n.read_at is null and n.link = '/chat/' || p_conv
       and n.user_id <> auth.uid() and not (n.user_id = any(v_mentions));
    insert into public.notifications (user_id, kind, title, body, link)
    select u, 'nachricht',
           left(case when c.kind = 'einzel' then 'Nachricht von ' || v_sender else 'Neue Nachricht: ' || public.conversation_title(p_conv, u) end, 160),
           left(case when c.kind = 'einzel' then '' else v_sender || ': ' end || case when v_body = '' then '📎 Datei' else v_body end, 500),
           '/chat/' || p_conv
      from public.conversation_participants(p_conv) u
     where u <> auth.uid() and not (u = any(v_mentions))
       and not exists (select 1 from public.conversation_members m where m.conversation_id = p_conv and m.user_id = u and m.muted)
       and not exists (select 1 from public.notifications n where n.user_id = u and n.kind = 'nachricht' and n.read_at is null and n.link = '/chat/' || p_conv)
       and coalesce((select s.enabled from public.notification_settings s where s.user_id = u and s.kind = 'nachricht'), true);
  end if;
  return v_id;
end;
$$;

create function public.chat_edit(p_msg uuid, p_body text) returns void
language plpgsql security definer set search_path = ''
as $$
declare m public.messages; v_body text := trim(coalesce(p_body, ''));
begin
  perform public.assert_chat();
  select * into m from public.messages where id = p_msg;
  if not found or m.sender_id is distinct from auth.uid() then raise exception 'Nur eigene Nachrichten können bearbeitet werden'; end if;
  if m.deleted_at is not null then raise exception 'Die Nachricht wurde gelöscht'; end if;
  if v_body = '' and m.attachment_path is null then raise exception 'Leere Nachricht'; end if;
  if length(v_body) > 4000 then raise exception 'Die Nachricht ist zu lang (max. 4000 Zeichen)'; end if;
  update public.messages set body = v_body, edited_at = now() where id = p_msg;
end;
$$;

-- Gibt den Dateipfad zurück, damit die Datei im Speicher entfernt werden kann.
create function public.chat_delete(p_msg uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare m public.messages;
begin
  perform public.assert_chat();
  select * into m from public.messages where id = p_msg;
  if not found then raise exception 'Nachricht nicht gefunden'; end if;
  if m.sender_id is distinct from auth.uid() then
    if not (public.has_permission('messages.manage') and public.can_access_conversation(m.conversation_id)) then
      raise exception 'Nur eigene Nachrichten können gelöscht werden';
    end if;
    perform public.write_audit('message.delete', 'message', p_msg::text,
                               jsonb_build_object('sender', m.sender_id, 'body', left(m.body, 200)), null, '{}'::jsonb);
  end if;
  update public.messages set body = '', attachment_path = null, attachment_name = null, attachment_mime = null,
         attachment_size = null, mentions = '{}', deleted_at = now()
   where id = p_msg;
  return m.attachment_path;
end;
$$;

create function public.chat_mark_read(p_conv uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.can_access_conversation(p_conv) then return; end if;
  insert into public.conversation_members (conversation_id, user_id, last_read_at) values (p_conv, auth.uid(), now())
  on conflict (conversation_id, user_id) do update set last_read_at = now();
  update public.notifications set read_at = now()
   where user_id = auth.uid() and read_at is null and link = '/chat/' || p_conv;
end;
$$;

create function public.chat_set_muted(p_conv uuid, p_muted boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.can_access_conversation(p_conv) then raise exception 'Kein Zugriff auf diesen Chat'; end if;
  insert into public.conversation_members (conversation_id, user_id, muted) values (p_conv, auth.uid(), p_muted)
  on conflict (conversation_id, user_id) do update set muted = p_muted;
end;
$$;

-- Übersicht: alle Chats, die ich sehen darf, mit letzter Nachricht und Ungelesenen.
create function public.chat_list() returns table (
  id uuid, kind text, title text, last_message_at timestamptz, last_body text, last_sender text, unread int, muted boolean
)
language sql stable security definer set search_path = ''
as $$
  with mine as (
    select c.* from public.conversations c
     where public.has_permission('chat.use')
       and (c.kind = 'zentral'
         or (c.kind in ('einzel', 'gruppe') and exists (select 1 from public.conversation_members m where m.conversation_id = c.id and m.user_id = auth.uid() and m.explicit))
         or (c.kind = 'klasse' and c.class_key = public.class_key_of(auth.uid()))
         or (c.kind in ('team', 'auftrag') and public.can_access_conversation(c.id)))
  )
  select c.id, c.kind, public.conversation_title(c.id, auth.uid()), c.last_message_at,
         lm.body, lm.sender,
         (select count(*)::int from public.messages x
           where x.conversation_id = c.id and x.deleted_at is null and x.sender_id is distinct from auth.uid()
             and x.created_at > coalesce(cm.last_read_at, '-infinity')),
         coalesce(cm.muted, false)
    from mine c
    left join public.conversation_members cm on cm.conversation_id = c.id and cm.user_id = auth.uid()
    left join lateral (
      select case when x.deleted_at is not null then 'Nachricht gelöscht'
                  when x.body = '' then '📎 ' || coalesce(x.attachment_name, 'Datei') else left(x.body, 120) end as body,
             (select trim(p.first_name || ' ' || p.last_name) from public.profiles p where p.id = x.sender_id) as sender
        from public.messages x where x.conversation_id = c.id order by x.created_at desc limit 1
    ) lm on true
   order by (c.kind = 'zentral') desc, c.last_message_at desc nulls last, c.created_at desc;
$$;

-- Personen eines Chats (für Anzeige und Erwähnungen).
create function public.chat_members(p_conv uuid) returns table (id uuid, name text, is_admin boolean)
language sql stable security definer set search_path = ''
as $$
  select p.id, trim(p.first_name || ' ' || p.last_name),
         coalesce((select m.is_admin from public.conversation_members m where m.conversation_id = p_conv and m.user_id = p.id), false)
    from public.profiles p
   where public.can_access_conversation(p_conv) and p.id in (select public.conversation_participants(p_conv))
     and (not p.hidden_from_member_list or p.id = auth.uid())
   order by 2;
$$;

create function public.chat_search(p_q text) returns table (
  id uuid, conversation_id uuid, title text, body text, sender text, created_at timestamptz
)
language sql stable security definer set search_path = ''
as $$
  select m.id, m.conversation_id, public.conversation_title(m.conversation_id, auth.uid()), left(m.body, 300),
         (select trim(p.first_name || ' ' || p.last_name) from public.profiles p where p.id = m.sender_id), m.created_at
    from public.messages m
   where length(trim(coalesce(p_q, ''))) >= 2 and m.deleted_at is null
     and m.body ilike '%' || replace(replace(replace(trim(p_q), '\', '\\'), '%', '\%'), '_', '\_') || '%'
     and public.can_access_conversation(m.conversation_id)
   order by m.created_at desc limit 50;
$$;

create function public.chat_unread_total() returns int
language sql stable security definer set search_path = ''
as $$ select coalesce(sum(unread), 0)::int from public.chat_list() where not muted; $$;

-- ===============================================================
-- Benachrichtigungen
-- ===============================================================
create function public.notifications_mark_read(p_id uuid) returns void
language sql security definer set search_path = ''
as $$
  update public.notifications set read_at = now()
   where user_id = auth.uid() and read_at is null and (p_id is null or id = p_id);
$$;

create function public.notification_setting(p_kind text, p_enabled boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  if not exists (select 1 from public.notification_kinds where key = p_kind) then raise exception 'Unbekannte Art'; end if;
  insert into public.notification_settings (user_id, kind, enabled) values (auth.uid(), p_kind, p_enabled)
  on conflict (user_id, kind) do update set enabled = p_enabled;
end;
$$;

-- Systemmitteilung an alle aktiven Mitglieder (Owner oder messages.manage).
create function public.send_system_message(p_title text, p_body text) returns int
language plpgsql security definer set search_path = ''
as $$
declare v_n int; v_title text := trim(coalesce(p_title, ''));
begin
  if not (public.is_owner() or public.has_permission('messages.manage')) then raise exception 'Keine Berechtigung: messages.manage'; end if;
  if length(v_title) < 2 or length(v_title) > 120 then raise exception 'Der Titel braucht 2 bis 120 Zeichen'; end if;
  v_n := public.notify(array(select id from public.profiles where status = 'active' or is_owner),
                        'system', (case when public.is_owner() then 'Owner-Mitteilung: ' else 'Mitteilung: ' end) || v_title,
                        left(coalesce(p_body, ''), 500), '/benachrichtigungen');
  perform public.write_audit('system.message', 'notification', null, null,
                             jsonb_build_object('title', v_title, 'body', left(coalesce(p_body, ''), 500)), '{}'::jsonb);
  return v_n;
end;
$$;

-- ===============================================================
-- Automatische Benachrichtigungen aus anderen Modulen
-- ===============================================================
create function public.trg_notify_task_assignee() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare t public.tasks;
begin
  if new.user_id = auth.uid() then return new; end if;
  select * into t from public.tasks where id = new.task_id;
  perform public.notify(array[new.user_id], 'aufgabe', 'Neue Aufgabe: ' || t.title,
                        case when t.due_at is null then '' else 'Frist: ' || to_char(t.due_at at time zone 'Europe/Berlin', 'DD.MM.YYYY HH24:MI') end,
                        '/aufgaben/' || t.id);
  return new;
end;
$$;
create trigger task_assignee_notify after insert on public.task_assignees
for each row execute function public.trg_notify_task_assignee();

create function public.trg_notify_task_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.approved_at is not null and old.approved_at is null then
    perform public.notify(array(select user_id from public.task_assignees where task_id = new.id), 'aufgabe',
                          'Aufgabe abgenommen: ' || new.title, '', '/aufgaben/' || new.id);
  elsif new.status = 'erledigt' and old.status <> 'erledigt' and new.needs_approval and new.responsible_id is not null then
    perform public.notify(array[new.responsible_id], 'aufgabe', 'Bitte abnehmen: ' || new.title,
                          'Die Aufgabe wurde als erledigt gemeldet.', '/aufgaben/' || new.id);
  end if;
  return new;
end;
$$;
create trigger task_change_notify after update on public.tasks
for each row execute function public.trg_notify_task_change();

create function public.trg_notify_order() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_people uuid[];
begin
  if tg_op = 'INSERT' then
    perform public.notify(array(select id from public.profiles p where (p.status = 'active' or p.is_owner)
                                  and public.user_has_permission(p.id, 'orders.view')),
                          'auftrag_neu', 'Neuer Auftrag: ' || new.title,
                          to_char(new.starts_at at time zone 'Europe/Berlin', 'DD.MM.YYYY HH24:MI') || coalesce(', ' || nullif(new.location, ''), ''),
                          '/auftraege/' || new.id);
    return new;
  end if;
  if new.status is distinct from old.status or new.starts_at is distinct from old.starts_at
     or new.ends_at is distinct from old.ends_at or new.location is distinct from old.location then
    v_people := array(select user_id from public.order_members where order_id = new.id) || new.lead_id;
    perform public.notify(v_people, 'auftrag_aenderung', 'Auftrag geändert: ' || new.title,
                          case when new.status is distinct from old.status then 'Neuer Status: ' || initcap(replace(new.status, '_', ' '))
                               else 'Zeit oder Ort wurde geändert.' end,
                          '/auftraege/' || new.id);
  end if;
  return new;
end;
$$;
create trigger order_notify after insert or update on public.orders
for each row execute function public.trg_notify_order();

create function public.trg_notify_order_member() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare o public.orders;
begin
  select * into o from public.orders where id = new.order_id;
  perform public.notify(array[new.user_id], 'auftrag_aenderung', 'Du bist im Team: ' || o.title,
                        coalesce(nullif(new.task, ''), ''), '/auftraege/' || o.id);
  return new;
end;
$$;
create trigger order_member_notify after insert on public.order_members
for each row execute function public.trg_notify_order_member();

create function public.trg_notify_attendee() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare e public.events;
begin
  select * into e from public.events where id = new.event_id;
  perform public.notify(array[new.user_id], 'termin', 'Einladung: ' || e.title,
                        to_char(e.starts_at at time zone 'Europe/Berlin', 'DD.MM.YYYY HH24:MI'), '/kalender/' || e.id);
  return new;
end;
$$;
create trigger attendee_notify after insert on public.event_attendees
for each row execute function public.trg_notify_attendee();

create function public.trg_notify_item_condition() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.condition in ('defekt', 'vermisst') and old.condition is distinct from new.condition then
    perform public.notify(array(select id from public.profiles p where (p.status = 'active' or p.is_owner)
                                  and public.user_has_permission(p.id, 'inventory.edit')),
                          'inventar', 'Gerät ' || new.condition || ': ' || new.name, new.inventory_number, '/inventar/' || new.id);
  end if;
  return new;
end;
$$;
create trigger item_condition_notify after update on public.items
for each row execute function public.trg_notify_item_condition();

create function public.trg_notify_new_member() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.status = 'pending' then
    perform public.notify(array(select id from public.profiles p where p.id <> new.id and (p.status = 'active' or p.is_owner)
                                  and public.user_has_permission(p.id, 'users.manage')),
                          'mitglied_neu', 'Neues Konto wartet auf Freigabe',
                          trim(new.first_name || ' ' || new.last_name), '/benutzer?status=pending');
  end if;
  return new;
end;
$$;
create trigger profile_pending_notify after insert on public.profiles
for each row execute function public.trg_notify_new_member();

-- ===============================================================
-- Dateien im Chat (privat, nur für Chat-Teilnehmende)
-- ===============================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-files', 'chat-files', false, 26214400, array[
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic',
  'application/pdf', 'text/plain', 'text/csv', 'application/zip',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/wav',
  'video/mp4', 'video/webm', 'video/quicktime'])
on conflict (id) do nothing;

create function public.chat_file_conv(p_name text) returns uuid
language sql immutable set search_path = ''
as $$
  select case when (storage.foldername(p_name))[1] ~ '^[0-9a-f-]{36}$' then (storage.foldername(p_name))[1]::uuid end;
$$;

create policy "Chatdateien lesen" on storage.objects for select to authenticated
  using (bucket_id = 'chat-files' and public.can_access_conversation(public.chat_file_conv(name)));
-- Hochladen nur in Chats, die man nutzen darf, und nur im eigenen Unterordner.
create policy "Chatdateien hochladen" on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-files' and public.can_access_conversation(public.chat_file_conv(name))
              and (storage.foldername(name))[2] = (select auth.uid())::text);
create policy "Eigene Chatdateien löschen" on storage.objects for delete to authenticated
  using (bucket_id = 'chat-files' and ((storage.foldername(name))[2] = (select auth.uid())::text
         or (public.has_permission('messages.manage') and public.can_access_conversation(public.chat_file_conv(name)))));

-- ===============================================================
-- Row Level Security
-- ===============================================================
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
alter table public.notifications enable row level security;
alter table public.notification_settings enable row level security;
alter table public.notification_kinds enable row level security;

revoke all on public.conversations, public.conversation_members, public.messages, public.notifications,
              public.notification_settings, public.notification_kinds from anon;
revoke insert, update, delete, truncate on public.conversations, public.conversation_members, public.messages,
              public.notifications, public.notification_settings, public.notification_kinds from authenticated;

create policy "Chats lesen" on public.conversations for select to authenticated
  using (public.can_access_conversation(id));
create policy "Eigener Lesestand" on public.conversation_members for select to authenticated
  using (user_id = (select auth.uid()) or public.can_access_conversation(conversation_id));
create policy "Nachrichten lesen" on public.messages for select to authenticated
  using (public.can_access_conversation(conversation_id));
create policy "Eigene Benachrichtigungen" on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Eigene Einstellungen" on public.notification_settings for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Arten lesen" on public.notification_kinds for select to authenticated using (true);

revoke all on function public.notify(uuid[], text, text, text, text) from public, anon, authenticated;
revoke all on function public.assert_chat() from public, anon;
revoke all on function public.chat_file_conv(text) from public, anon;

-- Live-Aktualisierung (Supabase Realtime beachtet die RLS-Regeln oben).
alter publication supabase_realtime add table public.messages;
alter publication supabase_realtime add table public.notifications;

create or replace function public.health_check()
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('ok', true, 'db_time', now(), 'schema_version', '20261215000012');
$$;
