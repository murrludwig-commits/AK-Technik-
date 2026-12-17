-- ===============================================================
-- Lehrkräfte nur per Freischaltung:
-- Bei der eigenen Angabe nach der Anmeldung kann man nur noch
-- „Schüler/in“ wählen. Lehrer/in setzt die AK-Leitung – über
-- „E-Mail freischalten“ oder in der Benutzerverwaltung.
-- ===============================================================

create or replace function public.set_my_class(p_type text, p_level int, p_label text) returns void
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
    if not p.is_owner then
      raise exception 'Lehrkräfte werden von der AK-Leitung freigeschaltet. Bitte wende dich an sie.' using errcode = '42501';
    end if;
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
    raise exception 'Bitte Schüler/in wählen';
  end if;
  perform public.write_audit('profile.class_set', 'profile', auth.uid()::text, null,
    jsonb_build_object('person_type', p_type, 'class_level', case when p_type = 'schueler' then p_level end));
end;
$$;
revoke all on function public.set_my_class(text, int, text) from public, anon;
grant execute on function public.set_my_class(text, int, text) to authenticated;

-- AK-Leitung stellt Lehrer/in bzw. Schüler/in um (protokolliert).
create function public.admin_set_person_type(p_user uuid, p_type text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v public.profiles;
begin
  v := public.assert_can_manage(p_user);
  if p_type = 'lehrer' then
    update public.profiles set person_type = 'lehrer', class_level = null, class_label = null, graduation_year = null
     where id = p_user;
  elsif p_type = 'schueler' then
    update public.profiles
       set person_type = 'schueler',
           graduation_year = coalesce(graduation_year, public.default_graduation_year(class_level))
     where id = p_user;
  else
    raise exception 'Bitte Schüler/in oder Lehrer/in wählen';
  end if;
  perform public.write_audit('user.person_type', 'profile', p_user::text,
    jsonb_build_object('person_type', v.person_type, 'class_level', v.class_level),
    jsonb_build_object('person_type', p_type));
end;
$$;
revoke all on function public.admin_set_person_type(uuid, text) from public, anon;
grant execute on function public.admin_set_person_type(uuid, text) to authenticated;
