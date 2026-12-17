-- Klasse selbst ändern (im Profil) und automatisches Hochstufen zum Schuljahr.
-- Regeln: Die Klassenstufe darf nicht niedriger werden (sonst könnte man den Austritt
-- hinauszögern). Wechsel von Schüler/in zu Lehrer/in nur über die AK-Leitung.
-- Der Owner darf alles. Jede Änderung wird protokolliert, Admins bekommen eine Meldung.
-- Am 1. August steigt die Klassenstufe aller Schüler/innen um 1 – höchstens bis Klasse 9.

insert into public.notification_kinds values
  ('klasse', 'Mitglieder haben ihre Klasse geändert', 86)
on conflict do nothing;

create function public.change_my_class(p_type text, p_level int, p_label text) returns void
language plpgsql security definer set search_path = ''
as $$
declare p public.profiles; v_label text := left(nullif(trim(coalesce(p_label, '')), ''), 10); v_year int;
begin
  select * into p from public.profiles where id = auth.uid() for update;
  if not found then raise exception 'Nicht angemeldet' using errcode = '42501'; end if;
  if p_type not in ('schueler', 'lehrer') then raise exception 'Bitte Schüler/in oder Lehrer/in wählen'; end if;

  if p_type = 'lehrer' then
    if coalesce(p.person_type, '') <> 'lehrer' and not p.is_owner then
      raise exception 'Der Wechsel zu Lehrer/in geht nur über die AK-Leitung';
    end if;
    update public.profiles set person_type = 'lehrer', class_level = null, class_label = null, graduation_year = null
     where id = p.id;
  else
    if p_level is null or p_level not between 1 and 13 then raise exception 'Bitte eine Klassenstufe zwischen 1 und 13 angeben'; end if;
    if not p.is_owner and p.person_type = 'schueler' and p.class_level is not null and p_level < p.class_level then
      raise exception 'Die Klassenstufe kann nicht niedriger werden (bisher %). Bei einem Fehler hilft die AK-Leitung.', p.class_level;
    end if;
    v_year := case when p.class_level is distinct from p_level or coalesce(p.person_type, '') <> 'schueler' or p.graduation_year is null
                   then public.default_graduation_year(p_level) else p.graduation_year end;
    update public.profiles set person_type = 'schueler', class_level = p_level, class_label = v_label, graduation_year = v_year
     where id = p.id;
  end if;

  perform public.write_audit('profile.class_change', 'profile', p.id::text,
    jsonb_build_object('person_type', p.person_type, 'class_level', p.class_level, 'class_label', p.class_label, 'graduation_year', p.graduation_year),
    jsonb_build_object('person_type', p_type, 'class_level', case when p_type = 'schueler' then p_level end,
                       'class_label', case when p_type = 'schueler' then v_label end));
  if not p.is_owner then
    perform public.notify(array(select pr.id from public.profiles pr where (pr.status = 'active' or pr.is_owner)
                                   and public.user_has_permission(pr.id, 'users.manage')),
                          'klasse', trim(p.first_name || ' ' || p.last_name) || ' hat die Klasse geändert',
                          case when p_type = 'lehrer' then 'Lehrer/in'
                               else coalesce(p.class_label, p.class_level::text, '–') || ' → ' || coalesce(v_label, p_level::text) end,
                          '/benutzer/' || p.id);
  end if;
end;
$$;
revoke all on function public.change_my_class(text, int, text) from public, anon;
grant execute on function public.change_my_class(text, int, text) to authenticated;

-- Klassenbezeichnung mitziehen: „7b“ → „8b“ (nur wenn sie mit der alten Stufe beginnt).
create function public.promote_class_label(p_label text, p_old int, p_new int) returns text
language sql immutable set search_path = ''
as $$
  select case when p_label ~ ('^' || p_old::text || '(\D.*)?$')
              then p_new::text || substr(p_label, length(p_old::text) + 1)
              else p_label end;
$$;

-- Hochstufen zum neuen Schuljahr (1. August): +1, höchstens bis Klasse 9, nie herunter.
create function public.promote_classes() returns int
language plpgsql security definer set search_path = ''
as $$
declare n int;
begin
  update public.profiles
     set class_level = class_level + 1,
         class_label = public.promote_class_label(class_label, class_level, class_level + 1)
   where person_type = 'schueler' and class_level is not null and class_level < 9
     and status in ('active', 'pending');
  get diagnostics n = row_count;
  perform public.write_audit('profile.class_promote', 'profile', null, null, jsonb_build_object('anzahl', n));
  return n;
end;
$$;
revoke all on function public.promote_classes() from public, anon, authenticated;
revoke all on function public.promote_class_label(text, int, int) from public, anon;

-- 1. August, 03:10 Uhr deutscher Zeit (01:10 UTC im Sommer)
select cron.schedule('ak-klassen-hochstufen', '10 1 1 8 *', $$select public.promote_classes()$$);
