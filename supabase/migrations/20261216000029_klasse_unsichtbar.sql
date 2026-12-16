-- ===============================================================
-- 1. Pflichtangabe Klasse (oder Lehrer/in)
-- 2. Unsichtbarer Owner: Chatnachrichten, Aufträge, Aufgaben und
--    Kommentare des Owners sehen nur Administratoren und Personen,
--    die er markiert (Erwähnung, Team, Zuweisung).
-- ===============================================================

-- ---------------------------------------------------------------
-- 1. Klasse selbst eintragen – nur solange noch nichts eingetragen ist.
--    Spätere Änderungen nur durch die AK-Leitung (sonst könnte man sich
--    vor dem automatischen Austritt „jünger machen“).
-- ---------------------------------------------------------------
create function public.set_my_class(p_type text, p_level int, p_label text) returns void
language plpgsql security definer set search_path = ''
as $$
declare p public.profiles;
begin
  select * into p from public.profiles where id = auth.uid() for update;
  if not found then raise exception 'Nicht angemeldet' using errcode = '42501'; end if;
  if p.person_type = 'lehrer' or p.class_level is not null then
    raise exception 'Deine Angabe ist schon gespeichert. Änderungen nur über die AK-Leitung.';
  end if;
  if p_type = 'lehrer' then
    update public.profiles set person_type = 'lehrer', class_level = null, class_label = null, graduation_year = null
     where id = auth.uid();
  elsif p_type = 'schueler' then
    if p_level is null or p_level not between 1 and 13 then raise exception 'Bitte eine Klassenstufe zwischen 1 und 13 angeben'; end if;
    update public.profiles
       set person_type = 'schueler', class_level = p_level,
           class_label = left(nullif(trim(coalesce(p_label, '')), ''), 10),
           graduation_year = coalesce(graduation_year, public.default_graduation_year(p_level))
     where id = auth.uid();
  else
    raise exception 'Bitte Schüler/in oder Lehrer/in wählen';
  end if;
  perform public.write_audit('profile.class_set', 'profile', auth.uid()::text, null,
    jsonb_build_object('person_type', p_type, 'class_level', case when p_type = 'schueler' then p_level end));
end;
$$;
revoke all on function public.set_my_class(text, int, text) from public, anon;
grant execute on function public.set_my_class(text, int, text) to authenticated;

-- ---------------------------------------------------------------
-- 2. Unsichtbarer Owner
-- ---------------------------------------------------------------
create function public.owner_id() returns uuid
language sql stable security definer set search_path = ''
as $$ select id from public.profiles where is_owner limit 1; $$;

-- Owner oder Rolle „Administrator“ (für den angemeldeten Benutzer)
create function public.viewer_is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.profiles p left join public.roles r on r.id = p.role_id
                  where p.id = auth.uid() and (p.is_owner or r.key = 'admin'));
$$;

create function public.user_is_admin(p_user uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.profiles p left join public.roles r on r.id = p.role_id
                  where p.id = p_user and (p.is_owner or r.key = 'admin'));
$$;

-- Darf der angemeldete Benutzer einen Inhalt dieses Verfassers sehen?
-- Nur Inhalte des Owners sind eingeschränkt.
create function public.owner_content_visible(p_author uuid, p_marked uuid[]) returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_author is null or p_author is distinct from public.owner_id()
      or p_author = auth.uid() or public.viewer_is_admin()
      or auth.uid() = any(coalesce(p_marked, '{}'));
$$;

-- Chat: Nachrichten des Owners nur für Admins und Erwähnte
drop policy "Nachrichten lesen" on public.messages;
create policy "Nachrichten lesen" on public.messages for select to authenticated
  using (public.can_access_conversation(conversation_id) and public.owner_content_visible(sender_id, mentions));

create or replace function public.chat_list() returns table (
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
             and x.created_at > coalesce(cm.last_read_at, '-infinity')
             and public.owner_content_visible(x.sender_id, x.mentions)),
         coalesce(cm.muted, false)
    from mine c
    left join public.conversation_members cm on cm.conversation_id = c.id and cm.user_id = auth.uid()
    left join lateral (
      select case when x.deleted_at is not null then 'Nachricht gelöscht'
                  when x.body = '' then '📎 ' || coalesce(x.attachment_name, 'Datei') else left(x.body, 120) end as body,
             (select trim(p.first_name || ' ' || p.last_name) from public.profiles p where p.id = x.sender_id) as sender
        from public.messages x
       where x.conversation_id = c.id and public.owner_content_visible(x.sender_id, x.mentions)
       order by x.created_at desc limit 1
    ) lm on true
   order by (c.kind = 'zentral') desc, c.last_message_at desc nulls last, c.created_at desc;
$$;

create or replace function public.chat_search(p_q text) returns table (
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
     and public.owner_content_visible(m.sender_id, m.mentions)
   order by m.created_at desc limit 50;
$$;

-- Benachrichtigungen über Owner-Nachrichten nur an Admins (Erwähnte bekommen ohnehin „erwähnt“).
create function public.trg_hide_owner_notifications() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.kind = 'nachricht' and auth.uid() is not null and auth.uid() = public.owner_id()
     and not public.user_is_admin(new.user_id) then
    return null;   -- Meldung verwerfen
  end if;
  if new.kind = 'auftrag_neu' and new.link like '/auftraege/%' and not public.user_is_admin(new.user_id)
     and exists (select 1 from public.orders o
                  where o.id::text = substr(new.link, 12) and o.created_by = public.owner_id()
                    and o.lead_id is distinct from new.user_id
                    and not exists (select 1 from public.order_members m where m.order_id = o.id and m.user_id = new.user_id)) then
    return null;
  end if;
  return new;
end;
$$;
create trigger notifications_hide_owner before insert on public.notifications
for each row execute function public.trg_hide_owner_notifications();

-- Für bereits vorhandene ungelesene Sammelmeldungen: Owner-Text nicht in fremde Meldungen schreiben.
create function public.trg_hide_owner_notification_update() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.kind = 'nachricht' and auth.uid() is not null and auth.uid() = public.owner_id()
     and not public.user_is_admin(new.user_id) then
    return old;
  end if;
  return new;
end;
$$;
create trigger notifications_hide_owner_update before update on public.notifications
for each row execute function public.trg_hide_owner_notification_update();

-- Aufträge des Owners: nur Admins, Leitung und Team
create or replace function public.can_see_order(p_order uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_order_member(p_order)
      or (public.has_permission('orders.view')
          and (public.viewer_is_admin()
               or not exists (select 1 from public.orders o where o.id = p_order and o.created_by = public.owner_id())));
$$;

-- Auftragschat eines verborgenen Auftrags: nur Admins, Leitung und Team
create or replace function public.user_can_access_conversation(p_user uuid, p_conv uuid) returns boolean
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
                     or (public.user_has_permission(p_user, 'orders.edit')
                         and (public.user_is_admin(p_user)
                              or not exists (select 1 from public.orders o where o.id = c.order_id and o.created_by = public.owner_id())))
    else false end;
end;
$$;
revoke all on function public.user_can_access_conversation(uuid, uuid) from public, anon, authenticated;

-- Termine, die aus einem verborgenen Auftrag entstehen, ebenfalls verbergen
drop policy "Termine lesen" on public.events;
create policy "Termine lesen" on public.events for select to authenticated
  using ((order_id is null or public.can_see_order(order_id))
         and (public.has_permission('calendar.view')
              or exists (select 1 from public.event_attendees a where a.event_id = events.id and a.user_id = (select auth.uid()))));

-- Aufgaben des Owners: nur Admins, Zugewiesene, Verantwortliche und Team
create or replace function public.can_see_task(p_task uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_task_assignee(p_task)
      or ((public.has_permission('tasks.view') or public.has_permission('tasks.manage'))
          and (public.viewer_is_admin()
               or not exists (select 1 from public.tasks t where t.id = p_task and t.created_by = public.owner_id())));
$$;

-- Kommentare des Owners: nur Admins und Beteiligte der Aufgabe
drop policy "Kommentare lesen" on public.task_comments;
create policy "Kommentare lesen" on public.task_comments for select to authenticated
  using (public.can_see_task(task_id)
         and (user_id is distinct from public.owner_id() or user_id = (select auth.uid())
              or public.viewer_is_admin() or public.is_task_assignee(task_id)));

revoke all on function public.owner_content_visible(uuid, uuid[]), public.viewer_is_admin(),
              public.user_is_admin(uuid), public.owner_id() from public, anon;
grant execute on function public.owner_content_visible(uuid, uuid[]), public.viewer_is_admin(),
              public.user_is_admin(uuid), public.owner_id() to authenticated;

-- ---------------------------------------------------------------
-- Einzel- und Gruppenchats: Dort hat der Owner die Personen selbst gewählt –
-- seine Nachrichten sind für alle Mitglieder sichtbar. Verborgen wird nur
-- in gemeinsamen Chats (zentral, Klasse, Team, Auftrag).
-- ---------------------------------------------------------------
create function public.owner_message_visible(p_conv uuid, p_sender uuid, p_mentions uuid[]) returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.owner_content_visible(p_sender, p_mentions)
      or exists (select 1 from public.conversations c where c.id = p_conv and c.kind in ('einzel', 'gruppe'));
$$;
revoke all on function public.owner_message_visible(uuid, uuid, uuid[]) from public, anon;
grant execute on function public.owner_message_visible(uuid, uuid, uuid[]) to authenticated;

drop policy "Nachrichten lesen" on public.messages;
create policy "Nachrichten lesen" on public.messages for select to authenticated
  using (public.can_access_conversation(conversation_id)
         and public.owner_message_visible(conversation_id, sender_id, mentions));

create or replace function public.chat_list() returns table (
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
             and x.created_at > coalesce(cm.last_read_at, '-infinity')
             and (c.kind in ('einzel', 'gruppe') or public.owner_content_visible(x.sender_id, x.mentions))),
         coalesce(cm.muted, false)
    from mine c
    left join public.conversation_members cm on cm.conversation_id = c.id and cm.user_id = auth.uid()
    left join lateral (
      select case when x.deleted_at is not null then 'Nachricht gelöscht'
                  when x.body = '' then '📎 ' || coalesce(x.attachment_name, 'Datei') else left(x.body, 120) end as body,
             (select trim(p.first_name || ' ' || p.last_name) from public.profiles p where p.id = x.sender_id) as sender
        from public.messages x
       where x.conversation_id = c.id
         and (c.kind in ('einzel', 'gruppe') or public.owner_content_visible(x.sender_id, x.mentions))
       order by x.created_at desc limit 1
    ) lm on true
   order by (c.kind = 'zentral') desc, c.last_message_at desc nulls last, c.created_at desc;
$$;

create or replace function public.chat_search(p_q text) returns table (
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
     and public.owner_message_visible(m.conversation_id, m.sender_id, m.mentions)
   order by m.created_at desc limit 50;
$$;

-- Chat-Meldungen des Owners: in Einzel-/Gruppenchats normal, sonst nur an Admins.
create or replace function public.trg_hide_owner_notifications() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.kind = 'nachricht' and auth.uid() is not null and auth.uid() = public.owner_id()
     and not public.user_is_admin(new.user_id)
     and not exists (select 1 from public.conversations c
                      where new.link = '/chat/' || c.id and c.kind in ('einzel', 'gruppe')) then
    return null;
  end if;
  if new.kind = 'auftrag_neu' and new.link like '/auftraege/%' and not public.user_is_admin(new.user_id)
     and exists (select 1 from public.orders o
                  where o.id::text = substr(new.link, 12) and o.created_by = public.owner_id()
                    and o.lead_id is distinct from new.user_id
                    and not exists (select 1 from public.order_members m where m.order_id = o.id and m.user_id = new.user_id)) then
    return null;
  end if;
  return new;
end;
$$;

create or replace function public.trg_hide_owner_notification_update() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.kind = 'nachricht' and auth.uid() is not null and auth.uid() = public.owner_id()
     and not public.user_is_admin(new.user_id)
     and not exists (select 1 from public.conversations c
                      where new.link = '/chat/' || c.id and c.kind in ('einzel', 'gruppe')) then
    return old;
  end if;
  return new;
end;
$$;
