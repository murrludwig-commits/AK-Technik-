-- Eigene Galerie-Dateien bleiben für die hochladende Person sichtbar (auch Reste ohne Eintrag),
-- damit sie entfernt werden können.
create policy "Eigene Galeriedateien lesen" on storage.objects for select to authenticated
  using (bucket_id = 'gallery' and owner_id = (select auth.uid())::text);

-- Löschen in zwei Schritten: p_dry_run prüft nur das Recht und liefert die Pfade
-- (Dateien werden gelöscht, solange der Eintrag noch existiert), danach wird der Eintrag entfernt.
drop function public.gallery_delete(uuid);
create function public.gallery_delete(p_id uuid, p_dry_run boolean) returns text[]
language plpgsql security definer set search_path = ''
as $$
declare g public.gallery_photos;
begin
  select * into g from public.gallery_photos where id = p_id;
  if not found then raise exception 'Foto nicht gefunden'; end if;
  if g.uploaded_by is distinct from auth.uid() and not public.viewer_is_admin() then
    raise exception 'Nur eigene Fotos können gelöscht werden' using errcode = '42501';
  end if;
  if not coalesce(p_dry_run, false) then
    delete from public.gallery_photos where id = p_id;
    perform public.write_audit('gallery.delete', 'gallery_photos', p_id::text, jsonb_build_object('status', g.status, 'von', g.uploaded_by), null);
  end if;
  return array[g.path, g.thumb_path];
end;
$$;
revoke all on function public.gallery_delete(uuid, boolean) from public, anon, authenticated;
grant execute on function public.gallery_delete(uuid, boolean) to authenticated;
