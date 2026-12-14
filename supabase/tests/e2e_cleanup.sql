-- NUR TEST-DATENBANK: entfernt alle Daten der Browser-Tests wieder.
-- Vorher Inventar- und Profilfotos mit tests/e2e/fotos-aufraeumen.mjs entfernen (Storage erlaubt kein Löschen per SQL).
-- Schaltet den Schreibschutz des Protokolls kurz ab – niemals auf Produktivdaten ausführen.
begin;
delete from public.items;
delete from public.locations;
delete from public.invitations;
delete from auth.users where email like 'e2e-%@test.invalid';
alter table public.audit_log disable trigger audit_log_immutable;
delete from public.audit_log;
alter table public.audit_log enable trigger audit_log_immutable;
alter sequence public.member_number_seq restart with 1;
alter sequence public.inventory_number_seq restart with 1;
commit;
