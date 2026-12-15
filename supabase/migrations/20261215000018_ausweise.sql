-- AK Technik Center – Phase 7: Mitarbeiterausweise (Konzept §10)
-- Karten mit Kartennummer (Mitglied/Besucher), Sperren, Neu ausstellen, Verlust melden,
-- gedruckte Karten mit festem Karten-Code, Besucher-Link mit wechselndem Code,
-- manuelle Prüfung per Kartennummer, Missbrauchserkennung, Design (Logo, Titel, Farben je Rolle).
-- Codes sind reine Zufallskennungen; die Gültigkeit prüft ausschließlich der Server.
-- UPDATE/DELETE immer mit WHERE.

-- ===============================================================
-- Tabellen
-- ===============================================================
create sequence public.badge_card_seq start 1;

create table public.badge_cards (
  id              uuid primary key default gen_random_uuid(),
  card_number     text not null unique default ('K-' || lpad(nextval('public.badge_card_seq')::text, 5, '0')),
  kind            text not null check (kind in ('mitglied', 'besucher')),
  user_id         uuid references public.profiles(id) on delete cascade,
  visitor_name    text check (length(visitor_name) between 2 and 120),
  visitor_org     text check (length(visitor_org) <= 120),
  visitor_purpose text check (length(visitor_purpose) <= 200),
  valid_from      timestamptz,
  valid_until     timestamptz,
  status          text not null default 'aktiv' check (status in ('aktiv', 'gesperrt', 'verloren', 'ersetzt')),
  status_reason   text check (length(status_reason) <= 300),
  print_code      text not null unique default encode(extensions.gen_random_bytes(20), 'hex'),
  link_code       text unique,
  issued_by       uuid references public.profiles(id) on delete set null,
  issued_at       timestamptz not null default now(),
  printed_at      timestamptz,
  replaces        uuid references public.badge_cards(id) on delete set null,
  check ((kind = 'mitglied') = (user_id is not null)),
  check (kind = 'mitglied' or (visitor_name is not null and valid_from is not null and valid_until is not null
                               and valid_until > valid_from and link_code is not null))
);
-- Pro Mitglied genau eine aktuelle Karte (ersetzte bleiben als Verlauf)
create unique index badge_cards_current on public.badge_cards (user_id) where kind = 'mitglied' and status <> 'ersetzt';
create index badge_cards_kind_idx on public.badge_cards (kind, status);

create table public.badge_design (
  id         boolean primary key default true check (id),
  title      text not null default 'AK Technik' check (length(title) between 1 and 40),
  subtitle   text not null default '' check (length(subtitle) <= 60),
  logo_path  text,
  colors     jsonb not null default '{"owner":"#f5b301","admin":"#22d3ee","mitarbeiter":"#38bdf8","mitglied":"#22d3ee","ehemalig":"#94a3b8","besucher":"#a78bfa"}'::jsonb,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.badge_design default values;

alter table public.badge_tokens alter column user_id drop not null;
alter table public.badge_tokens add column card_id uuid references public.badge_cards(id) on delete cascade;
alter table public.badge_scans add column card_id uuid references public.badge_cards(id) on delete set null;
alter table public.badge_scans add column method text not null default 'app' check (method in ('app', 'link', 'karte', 'manuell'));
create index badge_scans_card_idx on public.badge_scans (card_id, scanned_at desc);

-- Rechte: Karten lesen (ohne geheime Codes) – eigene oder mit badges.manage
alter table public.badge_cards enable row level security;
alter table public.badge_design enable row level security;
revoke all on public.badge_cards from anon, authenticated;
grant select (id, card_number, kind, user_id, visitor_name, visitor_org, visitor_purpose, valid_from, valid_until,
              status, status_reason, issued_by, issued_at, printed_at, replaces) on public.badge_cards to authenticated;
create policy badge_cards_read on public.badge_cards for select to authenticated
  using (user_id = (select auth.uid()) or public.has_permission('badges.manage'));
revoke all on public.badge_design from anon, authenticated;
grant select on public.badge_design to anon, authenticated;
create policy badge_design_read on public.badge_design for select to anon, authenticated using (true);

-- Logo (öffentlich lesbar, damit auch Besucher-Links es zeigen; kein SVG)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('branding', 'branding', true, 1048576, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;
create policy "Logo hochladen" on storage.objects for insert to authenticated
  with check (bucket_id = 'branding' and public.has_permission('badges.manage'));
create policy "Logo ersetzen" on storage.objects for update to authenticated
  using (bucket_id = 'branding' and public.has_permission('badges.manage'));
create policy "Logo löschen" on storage.objects for delete to authenticated
  using (bucket_id = 'branding' and public.has_permission('badges.manage'));
create policy "Logo lesen" on storage.objects for select to anon, authenticated
  using (bucket_id = 'branding');

-- ===============================================================
-- Hilfsfunktionen
-- ===============================================================
create function public.badge_admins() returns uuid[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(p.id), '{}') from public.profiles p
   where (p.status = 'active' or p.is_owner) and public.user_has_permission(p.id, 'badges.manage');
$$;

-- Aktuelle Karte eines Mitglieds; aktive Mitglieder bekommen beim ersten Mal automatisch eine.
create function public.badge_member_card(p_user uuid) returns public.badge_cards
language plpgsql security definer set search_path = ''
as $$
declare c public.badge_cards; v public.profiles;
begin
  select * into c from public.badge_cards where user_id = p_user and kind = 'mitglied' and status <> 'ersetzt';
  if found then return c; end if;
  select * into v from public.profiles where id = p_user;
  if not found or not (v.is_owner or v.status = 'active') then return null; end if;
  insert into public.badge_cards (kind, user_id, issued_by) values ('mitglied', p_user, null)
  on conflict do nothing returning * into c;
  if c.id is null then
    select * into c from public.badge_cards where user_id = p_user and kind = 'mitglied' and status <> 'ersetzt';
  else
    perform public.write_audit('badge.issue', 'badge_card', c.id::text, null,
      jsonb_build_object('karte', c.card_number, 'automatisch', true), '{}'::jsonb);
  end if;
  return c;
end;
$$;

-- Bewertet eine Karte, protokolliert den Scan, erkennt Missbrauch und liefert das Prüfergebnis.
create function public.badge_result(p_card uuid, p_method text, p_expired boolean) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c public.badge_cards; v public.profiles; v_role text; v_role_key text; v_until date;
  v_valid boolean := false; v_reason text; v_last timestamptz; v_bad int; v_perms jsonb; v_name text;
begin
  select * into c from public.badge_cards where id = p_card;
  if c.kind = 'mitglied' then
    select * into v from public.profiles where id = c.user_id;
    select name, key into v_role, v_role_key from public.roles where id = v.role_id;
    v_until := public.badge_valid_until(v);
    v_name := trim(v.first_name || ' ' || v.last_name);
  else
    v_name := c.visitor_name;
    v_role := 'Besucher';
    v_role_key := 'besucher';
  end if;
  select max(scanned_at) into v_last from public.badge_scans where card_id = c.id and valid;

  if p_expired then
    v_reason := 'Code abgelaufen – bitte den Ausweis neu anzeigen lassen (möglicherweise ein Screenshot).';
  elsif c.status = 'ersetzt' then
    v_reason := 'Alte Karte – sie wurde durch eine neue ersetzt und ist ungültig.';
  elsif c.status = 'verloren' then
    v_reason := 'Als VERLOREN gemeldet – Karte einbehalten und Admin informieren.';
  elsif c.status = 'gesperrt' then
    v_reason := 'Ausweis gesperrt' || coalesce(': ' || c.status_reason, '.');
  elsif c.kind = 'besucher' and now() < c.valid_from then
    v_reason := 'Besucherausweis noch nicht gültig (ab ' || to_char(c.valid_from at time zone 'Europe/Berlin', 'DD.MM.YYYY HH24:MI') || ' Uhr).';
  elsif c.kind = 'besucher' and now() > c.valid_until then
    v_reason := 'Besucherausweis abgelaufen.';
  elsif c.kind = 'mitglied' and not v.is_owner and v.status = 'blocked' then
    v_reason := 'Konto gesperrt.';
  elsif c.kind = 'mitglied' and not v.is_owner and v.status = 'alumni' then
    v_reason := 'Mitgliedschaft beendet.';
  elsif c.kind = 'mitglied' and not v.is_owner and v.status <> 'active' then
    v_reason := 'Konto noch nicht freigegeben.';
  elsif c.kind = 'mitglied' and v_until is not null and v_until < current_date then
    v_reason := 'Ausweis abgelaufen.';
  else
    v_valid := true;
    v_reason := 'Gültig';
  end if;

  insert into public.badge_scans (scanned_by, user_id, card_id, valid, reason, method)
  values (auth.uid(), c.user_id, c.id, v_valid, v_reason, p_method);

  -- Missbrauchserkennung: gesperrte/verlorene/alte Karte vorgezeigt (sofort) oder
  -- dreimal ungültig innerhalb von 10 Minuten → Meldung an alle Ausweis-Verwalter (einmal je Vorfall).
  if not v_valid then
    select count(*) into v_bad from public.badge_scans
     where card_id = c.id and not valid and scanned_at > now() - interval '10 minutes';
    if (c.status in ('gesperrt', 'verloren', 'ersetzt') and v_bad = 1) or v_bad = 3 then
      perform public.notify(public.badge_admins(), 'system',
        'Ausweis-Warnung: ' || c.card_number || ' (' || v_name || ')',
        case when c.status in ('gesperrt', 'verloren', 'ersetzt') then 'Eine ' || c.status || 'e Karte wurde vorgezeigt. ' else 'Mehrere ungültige Scans in kurzer Zeit. ' end || v_reason,
        '/ausweis/protokoll?karte=' || c.card_number);
      perform public.write_audit('badge.misuse', 'badge_card', c.id::text, null,
        jsonb_build_object('karte', c.card_number, 'grund', v_reason, 'ungueltige_scans_10min', v_bad), '{}'::jsonb);
    end if;
  end if;

  if c.kind = 'mitglied' then
    v_perms := case when v.is_owner then '["Alle Rechte (Owner)"]'::jsonb
      else coalesce((select jsonb_agg(p.label order by p.sort) from public.permissions p
                      where public.user_has_permission(v.id, p.key)), '[]'::jsonb) end;
  end if;

  return jsonb_build_object(
    'valid', v_valid, 'reason', v_reason, 'method', p_method,
    'card_number', c.card_number, 'card_status', c.status, 'kind', c.kind,
    'user_id', c.user_id, 'name', v_name, 'role', v_role, 'role_key', case when v.is_owner then 'owner' else v_role_key end,
    'class', case when c.kind = 'mitglied' then coalesce(v.class_label, v.class_level::text) end,
    'member_number', v.member_number, 'status', v.status, 'is_owner', coalesce(v.is_owner, false),
    'valid_until', case when c.kind = 'mitglied' then to_jsonb(v_until) else to_jsonb(c.valid_until) end,
    'valid_from', case when c.kind = 'besucher' then to_jsonb(c.valid_from) end,
    'area', v.area, 'avatar_path', v.avatar_path, 'last_scan', v_last,
    'visitor_org', c.visitor_org, 'visitor_purpose', c.visitor_purpose,
    'email', v.email, 'phone', case when v.phone_visible then v.phone end,
    'permissions', coalesce(v_perms, '[]'::jsonb));
end;
$$;

-- ===============================================================
-- Ausstellen von Codes
-- ===============================================================
-- Eigener digitaler Ausweis: kurzlebige Kennung (90 s) – nur bei aktiver Karte.
create or replace function public.issue_badge_token() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v public.profiles; c public.badge_cards; v_token text; v_exp timestamptz := now() + interval '90 seconds';
begin
  select * into v from public.profiles where id = auth.uid();
  if not found then raise exception 'Nicht angemeldet'; end if;
  if not v.is_owner and v.status <> 'active' then raise exception 'Kein gültiger Ausweis: Mitgliedschaft nicht aktiv'; end if;
  c := public.badge_member_card(v.id);
  if c.status = 'verloren' then raise exception 'Dein Ausweis ist als verloren gemeldet. Ein Admin muss ihn neu ausstellen.'; end if;
  if c.status = 'gesperrt' then raise exception 'Dein Ausweis ist gesperrt%', coalesce(': ' || c.status_reason, '.'); end if;
  delete from public.badge_tokens where user_id = v.id and expires_at < now() - interval '1 minute';
  v_token := encode(extensions.gen_random_bytes(16), 'hex');
  insert into public.badge_tokens (token_hash, user_id, card_id, expires_at)
  values (encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), v.id, c.id, v_exp);
  return jsonb_build_object('token', v_token, 'expires_at', v_exp);
end;
$$;

-- Besucher (ohne Konto): Link-Code → Ausweisdaten und kurzlebige Kennung
create function public.visitor_badge(p_link text) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('card_number', c.card_number, 'name', c.visitor_name, 'org', c.visitor_org,
    'purpose', c.visitor_purpose, 'valid_from', c.valid_from, 'valid_until', c.valid_until, 'status', c.status,
    'usable', c.status = 'aktiv' and now() between c.valid_from and c.valid_until)
    from public.badge_cards c where c.kind = 'besucher' and c.link_code = p_link and length(coalesce(p_link, '')) >= 24;
$$;

create function public.issue_visitor_token(p_link text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.badge_cards; v_token text; v_exp timestamptz := now() + interval '90 seconds';
begin
  select * into c from public.badge_cards where kind = 'besucher' and link_code = p_link and length(coalesce(p_link, '')) >= 24;
  if not found then raise exception 'Unbekannter Besucherausweis'; end if;
  if c.status <> 'aktiv' then raise exception 'Dieser Besucherausweis ist gesperrt'; end if;
  if now() < c.valid_from then raise exception 'Dieser Besucherausweis gilt erst ab %', to_char(c.valid_from at time zone 'Europe/Berlin', 'DD.MM.YYYY HH24:MI'); end if;
  if now() > c.valid_until then raise exception 'Dieser Besucherausweis ist abgelaufen'; end if;
  delete from public.badge_tokens where card_id = c.id and expires_at < now() - interval '1 minute';
  v_token := encode(extensions.gen_random_bytes(16), 'hex');
  insert into public.badge_tokens (token_hash, user_id, card_id, expires_at)
  values (encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), null, c.id, v_exp);
  return jsonb_build_object('token', v_token, 'expires_at', v_exp);
end;
$$;

-- ===============================================================
-- Prüfen (nur badges.manage)
-- ===============================================================
-- p_token: 32 Hex = Code aus App/Besucher-Link (kurzlebig), „p“ + 40 Hex = gedruckte Karte
create or replace function public.check_badge(p_token text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_tok public.badge_tokens; c public.badge_cards; v_t text := lower(trim(coalesce(p_token, '')));
begin
  if not public.has_permission('badges.manage') then
    raise exception 'Keine Berechtigung (badges.manage)' using errcode = '42501';
  end if;
  if v_t ~ '^p[0-9a-f]{40}$' then
    select * into c from public.badge_cards where print_code = substr(v_t, 2);
    if found then return public.badge_result(c.id, 'karte', false); end if;
  else
    select * into v_tok from public.badge_tokens where token_hash = encode(sha256(convert_to(v_t, 'UTF8')), 'hex');
    if found then
      if v_tok.card_id is null then
        c := public.badge_member_card(v_tok.user_id);
      else
        select * into c from public.badge_cards where id = v_tok.card_id;
      end if;
      if c.id is not null then
        return public.badge_result(c.id, case when c.kind = 'besucher' then 'link' else 'app' end, v_tok.expires_at < now());
      end if;
    end if;
  end if;
  insert into public.badge_scans (scanned_by, user_id, valid, reason, method) values (auth.uid(), null, false, 'unbekannt', 'app');
  return jsonb_build_object('valid', false, 'reason', 'Unbekannter Code – kein Ausweis dieses Systems.');
end;
$$;

-- Manuelle Eingabe: Kartennummer (K-00012) oder Mitgliedsnummer (AKT-0012)
create function public.check_badge_number(p_number text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.badge_cards; v_n text := upper(trim(coalesce(p_number, ''))); v_user uuid;
begin
  if not public.has_permission('badges.manage') then
    raise exception 'Keine Berechtigung (badges.manage)' using errcode = '42501';
  end if;
  if v_n ~ '^K-?\d{1,6}$' then
    v_n := 'K-' || lpad(regexp_replace(v_n, '\D', '', 'g'), 5, '0');
    select * into c from public.badge_cards where card_number = v_n;
  elsif v_n ~ '^AKT-?\d{1,6}$' then
    v_n := 'AKT-' || lpad(regexp_replace(v_n, '\D', '', 'g'), 4, '0');
    select id into v_user from public.profiles where member_number = v_n;
    if v_user is not null then c := public.badge_member_card(v_user); end if;
  end if;
  if c.id is null then
    insert into public.badge_scans (scanned_by, user_id, valid, reason, method) values (auth.uid(), null, false, 'unbekannte Nummer', 'manuell');
    return jsonb_build_object('valid', false, 'reason', 'Keine Karte mit dieser Nummer gefunden.', 'method', 'manuell');
  end if;
  return public.badge_result(c.id, 'manuell', false);
end;
$$;

-- ===============================================================
-- Verwalten
-- ===============================================================
create function public.my_badge() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.badge_cards;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  c := public.badge_member_card(auth.uid());
  if c.id is null then return null; end if;
  return jsonb_build_object('id', c.id, 'card_number', c.card_number, 'status', c.status, 'reason', c.status_reason, 'issued_at', c.issued_at);
end;
$$;

-- Verlust melden: sperrt sofort, informiert die Verwalter
create function public.report_badge_lost() returns void
language plpgsql security definer set search_path = ''
as $$
declare c public.badge_cards; v public.profiles;
begin
  select * into v from public.profiles where id = auth.uid();
  if not found then raise exception 'Nicht angemeldet'; end if;
  c := public.badge_member_card(v.id);
  if c.id is null then raise exception 'Du hast keinen Ausweis'; end if;
  if c.status = 'verloren' then raise exception 'Der Ausweis ist bereits als verloren gemeldet'; end if;
  update public.badge_cards set status = 'verloren', status_reason = 'Vom Mitglied als verloren gemeldet' where id = c.id;
  delete from public.badge_tokens where card_id = c.id;
  perform public.write_audit('badge.lost', 'badge_card', c.id::text, null, jsonb_build_object('karte', c.card_number), '{}'::jsonb);
  perform public.notify(public.badge_admins(), 'system', 'Ausweis verloren: ' || trim(v.first_name || ' ' || v.last_name),
    'Karte ' || c.card_number || ' ist gesperrt. Bitte neu ausstellen.', '/ausweis/verwaltung');
end;
$$;

create function public.badge_set_status(p_card uuid, p_status text, p_reason text) returns void
language plpgsql security definer set search_path = ''
as $$
declare c public.badge_cards;
begin
  if not public.has_permission('badges.manage') then
    raise exception 'Keine Berechtigung (badges.manage)' using errcode = '42501';
  end if;
  if p_status not in ('aktiv', 'gesperrt') then raise exception 'Ungültiger Status'; end if;
  if p_status = 'gesperrt' and length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Bitte einen Grund für die Sperre angeben'; end if;
  update public.badge_cards set status = p_status,
         status_reason = case when p_status = 'gesperrt' then left(trim(p_reason), 300) end
   where id = p_card and status in ('aktiv', 'gesperrt', 'verloren')
  returning * into c;
  if not found then raise exception 'Karte nicht gefunden oder bereits ersetzt'; end if;
  if p_status = 'gesperrt' then delete from public.badge_tokens where card_id = c.id; end if;
  perform public.write_audit(case when p_status = 'gesperrt' then 'badge.block' else 'badge.unblock' end, 'badge_card', c.id::text, null,
    jsonb_build_object('karte', c.card_number, 'grund', c.status_reason), '{}'::jsonb);
  if c.user_id is not null then
    perform public.notify(array[c.user_id], 'system',
      case when p_status = 'gesperrt' then 'Dein Ausweis wurde gesperrt' else 'Dein Ausweis ist wieder gültig' end,
      coalesce(c.status_reason, ''), '/ausweis');
  end if;
end;
$$;

-- Neu ausstellen: alte Karte → „ersetzt“ (sofort ungültig, auch gedruckt), neue Kartennummer und neuer Karten-Code
create function public.badge_reissue(p_card uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare c public.badge_cards; v_new uuid;
begin
  if not public.has_permission('badges.manage') then
    raise exception 'Keine Berechtigung (badges.manage)' using errcode = '42501';
  end if;
  update public.badge_cards set status = 'ersetzt', status_reason = 'Neu ausgestellt'
   where id = p_card and status <> 'ersetzt' returning * into c;
  if not found then raise exception 'Karte nicht gefunden oder bereits ersetzt'; end if;
  delete from public.badge_tokens where card_id = c.id;
  insert into public.badge_cards (kind, user_id, visitor_name, visitor_org, visitor_purpose, valid_from, valid_until, link_code, issued_by, replaces)
  values (c.kind, c.user_id, c.visitor_name, c.visitor_org, c.visitor_purpose, c.valid_from, c.valid_until,
          case when c.kind = 'besucher' then encode(extensions.gen_random_bytes(16), 'hex') end, auth.uid(), c.id)
  returning id into v_new;
  perform public.write_audit('badge.reissue', 'badge_card', v_new::text, null,
    jsonb_build_object('alte_karte', c.card_number, 'neue_karte', (select card_number from public.badge_cards where id = v_new)), '{}'::jsonb);
  if c.user_id is not null then
    perform public.notify(array[c.user_id], 'system', 'Neuer Ausweis ausgestellt',
      'Deine alte Karte ' || c.card_number || ' ist nicht mehr gültig.', '/ausweis');
  end if;
  return v_new;
end;
$$;

create function public.badge_visitor_create(p jsonb) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_from timestamptz := (p->>'valid_from')::timestamptz; v_until timestamptz := (p->>'valid_until')::timestamptz;
begin
  if not public.has_permission('badges.manage') then
    raise exception 'Keine Berechtigung (badges.manage)' using errcode = '42501';
  end if;
  if length(trim(coalesce(p->>'name', ''))) < 2 then raise exception 'Bitte den Namen des Besuchers angeben'; end if;
  if v_from is null or v_until is null or v_until <= v_from then raise exception 'Bitte einen gültigen Zeitraum angeben'; end if;
  if v_until < now() then raise exception 'Der Zeitraum liegt in der Vergangenheit'; end if;
  if v_until - v_from > interval '31 days' then raise exception 'Besucherausweise gelten höchstens 31 Tage'; end if;
  insert into public.badge_cards (kind, visitor_name, visitor_org, visitor_purpose, valid_from, valid_until, link_code, issued_by)
  values ('besucher', left(trim(p->>'name'), 120), nullif(left(trim(coalesce(p->>'org', '')), 120), ''),
          nullif(left(trim(coalesce(p->>'purpose', '')), 200), ''), v_from, v_until,
          encode(extensions.gen_random_bytes(16), 'hex'), auth.uid())
  returning id into v_id;
  perform public.write_audit('badge.visitor', 'badge_card', v_id::text, null,
    jsonb_build_object('name', trim(p->>'name'), 'von', v_from, 'bis', v_until), '{}'::jsonb);
  return v_id;
end;
$$;

-- Geheime Codes nur für Verwalter (zum Drucken bzw. Link weitergeben); markiert Druck
create function public.badge_codes(p_cards uuid[], p_mark_printed boolean) returns table (id uuid, print_code text, link_code text)
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_permission('badges.manage') then
    raise exception 'Keine Berechtigung (badges.manage)' using errcode = '42501';
  end if;
  if p_mark_printed then
    update public.badge_cards c set printed_at = now() where c.id = any(p_cards) and c.status = 'aktiv';
    perform public.write_audit('badge.print', 'badge_card', null, null,
      jsonb_build_object('karten', (select jsonb_agg(c.card_number) from public.badge_cards c where c.id = any(p_cards))), '{}'::jsonb);
  end if;
  return query select c.id, c.print_code, c.link_code from public.badge_cards c where c.id = any(p_cards);
end;
$$;

create function public.badge_design_save(p jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_colors jsonb := '{}'::jsonb; k text;
begin
  if not public.has_permission('badges.manage') then
    raise exception 'Keine Berechtigung (badges.manage)' using errcode = '42501';
  end if;
  foreach k in array array['owner', 'admin', 'mitarbeiter', 'mitglied', 'ehemalig', 'besucher'] loop
    if coalesce(p->'colors'->>k, '') ~ '^#[0-9a-fA-F]{6}$' then v_colors := v_colors || jsonb_build_object(k, lower(p->'colors'->>k)); end if;
  end loop;
  update public.badge_design set
    title = coalesce(nullif(left(trim(coalesce(p->>'title', '')), 40), ''), title),
    subtitle = left(trim(coalesce(p->>'subtitle', subtitle)), 60),
    logo_path = case when p ? 'logo_path' then nullif(p->>'logo_path', '') else logo_path end,
    colors = colors || v_colors, updated_by = auth.uid(), updated_at = now()
  where id;
  perform public.write_audit('badge.design', 'badge_design', null, null, p - 'logo_path', '{}'::jsonb);
end;
$$;

-- Eigene Scans (Mitglied) oder alle (Verwalter) lesen geht über RLS; Scan-Protokoll mit Namen für Verwalter
create function public.badge_scan_log(p_only_invalid boolean, p_card text, p_limit int) returns table (
  scanned_at timestamptz, valid boolean, reason text, method text, card_number text, name text, scanned_by_name text)
language sql stable security definer set search_path = ''
as $$
  select s.scanned_at, s.valid, s.reason, s.method, c.card_number,
         coalesce(nullif(trim(p.first_name || ' ' || p.last_name), ''), c.visitor_name, '–'),
         coalesce(nullif(trim(b.first_name || ' ' || b.last_name), ''), '–')
    from public.badge_scans s
    left join public.badge_cards c on c.id = s.card_id
    left join public.profiles p on p.id = s.user_id
    left join public.profiles b on b.id = s.scanned_by
   where public.has_permission('badges.manage')
     and (not p_only_invalid or not s.valid)
     and (coalesce(p_card, '') = '' or c.card_number = upper(p_card))
   order by s.scanned_at desc
   limit least(greatest(coalesce(p_limit, 200), 1), 2000);
$$;

revoke all on function public.badge_admins() from public, anon, authenticated;
revoke all on function public.badge_member_card(uuid) from public, anon, authenticated;
revoke all on function public.badge_result(uuid, text, boolean) from public, anon, authenticated;
revoke all on function public.visitor_badge(text), public.issue_visitor_token(text) from public;
grant execute on function public.visitor_badge(text), public.issue_visitor_token(text) to anon, authenticated;
revoke all on function public.check_badge_number(text), public.my_badge(), public.report_badge_lost(),
  public.badge_set_status(uuid, text, text), public.badge_reissue(uuid), public.badge_visitor_create(jsonb),
  public.badge_codes(uuid[], boolean), public.badge_design_save(jsonb), public.badge_scan_log(boolean, text, int) from public, anon;
grant execute on function public.check_badge_number(text), public.my_badge(), public.report_badge_lost(),
  public.badge_set_status(uuid, text, text), public.badge_reissue(uuid), public.badge_visitor_create(jsonb),
  public.badge_codes(uuid[], boolean), public.badge_design_save(jsonb), public.badge_scan_log(boolean, text, int) to authenticated;

create or replace function public.health_check() returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('ok', true, 'db_time', now(), 'schema_version', '20261215000018');
$$;
