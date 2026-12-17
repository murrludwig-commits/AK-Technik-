-- Fehlerbehebung: Die Löschregel „Datenschutz-Löschung“ las die geschützte Tabelle
-- privacy_purge direkt. Weil angemeldete Personen diese Tabelle nicht lesen dürfen,
-- schlug dadurch JEDES Löschen im Speicher fehl („permission denied for table privacy_purge“).
-- Jetzt prüft eine Funktion mit eigenen Rechten.
create function public.privacy_purge_pending(p_bucket text, p_name text) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.privacy_purge p where p.bucket = p_bucket and p.path = p_name); $$;
revoke all on function public.privacy_purge_pending(text, text) from public, anon;
grant execute on function public.privacy_purge_pending(text, text) to authenticated;

drop policy "Datenschutz-Löschung" on storage.objects;
create policy "Datenschutz-Löschung" on storage.objects for delete to authenticated
  using (public.has_permission('users.manage') and public.privacy_purge_pending(bucket_id, name));
