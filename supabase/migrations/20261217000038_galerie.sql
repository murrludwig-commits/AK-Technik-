-- Fotogalerie: Alle aktiven Mitglieder laden Fotos hoch (intern sichtbar für Mitglieder).
-- Admins geben einzelne Fotos öffentlich frei und bestätigen dabei die Einwilligung
-- der abgebildeten Personen. Öffentliche Fotos erscheinen auf /galerie ohne Anmeldung.
-- Der Browser verkleinert die Bilder vor dem Hochladen und entfernt dabei Metadaten (z. B. GPS).

create table public.gallery_photos (
  id           uuid primary key default gen_random_uuid(),
  path         text not null unique,
  thumb_path   text not null unique,
  order_id     uuid references public.orders(id) on delete set null,
  caption      text not null default '' check (length(caption) <= 200),
  width        int check (width between 1 and 10000),
  height       int check (height between 1 and 10000),
  status       text not null default 'ausstehend' check (status in ('ausstehend', 'intern', 'oeffentlich')),
  uploaded_by  uuid references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  published_by uuid references public.profiles(id) on delete set null,
  published_at timestamptz
);
create index gallery_photos_created_idx on public.gallery_photos (created_at desc);
create index gallery_photos_public_idx on public.gallery_photos (published_at desc) where status = 'oeffentlich';
create index gallery_photos_order_idx on public.gallery_photos (order_id);

alter table public.gallery_photos enable row level security;
-- Fertige Fotos sehen alle aktiven Mitglieder; eigene (auch unfertige) sieht man immer.
create policy "Galerie lesen" on public.gallery_photos for select to authenticated
  using (uploaded_by = (select auth.uid())
         or (status <> 'ausstehend' and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and (p.status = 'active' or p.is_owner))));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('gallery', 'gallery', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Speicher: öffentliche Fotos für alle, interne für aktive Mitglieder, eigene immer.
create policy "Galeriefotos lesen" on storage.objects for select to anon, authenticated
  using (bucket_id = 'gallery' and exists (
    select 1 from public.gallery_photos g
     where (g.path = name or g.thumb_path = name)
       and (g.status = 'oeffentlich'
            or g.uploaded_by = (select auth.uid())
            or (g.status = 'intern' and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and (p.status = 'active' or p.is_owner))))));
create policy "Galeriefotos hochladen" on storage.objects for insert to authenticated
  with check (bucket_id = 'gallery' and exists (
    select 1 from public.gallery_photos g
     where (g.path = name or g.thumb_path = name) and g.status = 'ausstehend' and g.uploaded_by = (select auth.uid())));
create policy "Galeriefotos löschen" on storage.objects for delete to authenticated
  using (bucket_id = 'gallery' and (
    not exists (select 1 from public.gallery_photos g where g.path = name or g.thumb_path = name)   -- Reste gelöschter Fotos
    or exists (select 1 from public.gallery_photos g where (g.path = name or g.thumb_path = name)
                 and (g.uploaded_by = (select auth.uid()) or public.viewer_is_admin()))));

-- Schritt 1: Platz für ein Foto anlegen (Pfade gehören der hochladenden Person).
create function public.gallery_begin(p_caption text, p_order uuid, p_width int, p_height int)
returns table (id uuid, path text, thumb_path text)
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid := gen_random_uuid(); v_base text;
begin
  perform public.assert_active_member();
  if (select count(*) from public.gallery_photos g where g.uploaded_by = auth.uid() and g.created_at > now() - interval '1 hour') >= 100 then
    raise exception 'Zu viele Fotos in kurzer Zeit – bitte später weitermachen';
  end if;
  if p_order is not null and not public.can_see_order(p_order) then raise exception 'Auftrag nicht gefunden'; end if;
  v_base := auth.uid()::text || '/' || v_id::text;
  insert into public.gallery_photos (id, path, thumb_path, order_id, caption, width, height, uploaded_by)
  values (v_id, v_base || '.jpg', v_base || '_t.jpg', p_order, left(trim(coalesce(p_caption, '')), 200), p_width, p_height, auth.uid());
  return query select v_id, v_base || '.jpg', v_base || '_t.jpg';
end;
$$;

-- Schritt 2: Hochladen abgeschlossen → intern sichtbar.
create function public.gallery_finish(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare g public.gallery_photos;
begin
  select * into g from public.gallery_photos where id = p_id and uploaded_by = auth.uid() and status = 'ausstehend';
  if not found then raise exception 'Foto nicht gefunden'; end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'gallery' and o.name = g.path)
     or not exists (select 1 from storage.objects o where o.bucket_id = 'gallery' and o.name = g.thumb_path) then
    raise exception 'Das Foto ist nicht vollständig hochgeladen';
  end if;
  update public.gallery_photos set status = 'intern' where id = p_id;
end;
$$;

-- Öffentlich freigeben (mit bestätigter Einwilligung) oder zurück auf intern. Nur Owner/Admins.
create function public.gallery_publish(p_id uuid, p_public boolean, p_consent boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.viewer_is_admin() or not public.mfa_satisfied() then raise exception 'Nur Admins können Fotos freigeben' using errcode = '42501'; end if;
  if p_public and not coalesce(p_consent, false) then
    raise exception 'Bitte bestätigen, dass alle abgebildeten Personen (bei Minderjährigen die Eltern) eingewilligt haben';
  end if;
  update public.gallery_photos
     set status = case when p_public then 'oeffentlich' else 'intern' end,
         published_by = case when p_public then auth.uid() end,
         published_at = case when p_public then now() end
   where id = p_id and status <> 'ausstehend';
  if not found then raise exception 'Foto nicht gefunden'; end if;
  perform public.write_audit(case when p_public then 'gallery.publish' else 'gallery.unpublish' end, 'gallery_photos', p_id::text, null,
                             jsonb_build_object('einwilligung_bestaetigt', p_consent));
end;
$$;

-- Foto löschen: eigenes oder als Admin. Gibt die Speicherpfade zurück (werden danach entfernt).
create function public.gallery_delete(p_id uuid) returns text[]
language plpgsql security definer set search_path = ''
as $$
declare g public.gallery_photos;
begin
  select * into g from public.gallery_photos where id = p_id;
  if not found then raise exception 'Foto nicht gefunden'; end if;
  if g.uploaded_by is distinct from auth.uid() and not public.viewer_is_admin() then
    raise exception 'Nur eigene Fotos können gelöscht werden' using errcode = '42501';
  end if;
  delete from public.gallery_photos where id = p_id;
  perform public.write_audit('gallery.delete', 'gallery_photos', p_id::text, jsonb_build_object('status', g.status, 'von', g.uploaded_by), null);
  return array[g.path, g.thumb_path];
end;
$$;

-- Öffentliche Galerie (ohne Anmeldung): Pfade, Bildunterschrift, Veranstaltung (nur Titel).
create function public.public_gallery(p_limit int, p_before timestamptz)
returns table (id uuid, path text, thumb_path text, caption text, width int, height int, published_at timestamptz, event_title text)
language sql stable security definer set search_path = ''
as $$
  select g.id, g.path, g.thumb_path, g.caption, g.width, g.height, g.published_at,
         case when o.public_event then o.title end
    from public.gallery_photos g left join public.orders o on o.id = g.order_id
   where g.status = 'oeffentlich' and (p_before is null or g.published_at < p_before)
   order by g.published_at desc
   limit least(greatest(coalesce(p_limit, 30), 1), 60);
$$;

do $$
declare f text;
begin
  foreach f in array array['public.gallery_begin(text, uuid, int, int)', 'public.gallery_finish(uuid)',
                           'public.gallery_publish(uuid, boolean, boolean)', 'public.gallery_delete(uuid)']
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  execute 'revoke all on function public.public_gallery(int, timestamptz) from public, anon, authenticated';
  execute 'grant execute on function public.public_gallery(int, timestamptz) to anon, authenticated';
end $$;
