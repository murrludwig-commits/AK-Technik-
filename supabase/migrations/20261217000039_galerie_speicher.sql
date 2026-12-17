-- Öffentliche Galeriefotos auch ohne Anmeldung abrufbar: Die Speicherregel prüft
-- über eine Funktion (Besucher dürfen die Fototabelle selbst nicht lesen).
create function public.gallery_object_visible(p_name text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.gallery_photos g
     where (g.path = p_name or g.thumb_path = p_name)
       and (g.status = 'oeffentlich'
            or g.uploaded_by = auth.uid()
            or (g.status = 'intern' and exists (select 1 from public.profiles p where p.id = auth.uid() and (p.status = 'active' or p.is_owner)))));
$$;
revoke all on function public.gallery_object_visible(text) from public;
grant execute on function public.gallery_object_visible(text) to anon, authenticated;

drop policy "Galeriefotos lesen" on storage.objects;
create policy "Galeriefotos lesen" on storage.objects for select to anon, authenticated
  using (bucket_id = 'gallery' and public.gallery_object_visible(name));
