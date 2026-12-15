-- NUR TEST-DATENBANK: entfernt alle Daten der Browser-Tests wieder.
-- Vorher alle Dateien (Fotos, Chat-Dateien, Wissensablage) mit tests/e2e/fotos-aufraeumen.mjs entfernen (Storage erlaubt kein Löschen per SQL).
-- Schaltet den Schreibschutz des Protokolls kurz ab – niemals auf Produktivdaten ausführen.
begin;
delete from public.files where true;
delete from public.folders where true;
delete from public.file_quotas where true;
delete from public.push_subscriptions where true;
delete from public.reminders where true;
delete from public.knowledge_docs where true;
delete from public.notifications where true;
delete from public.notification_settings where true;
delete from public.messages where true;
delete from public.conversation_members where true;
delete from public.conversations where kind <> 'zentral';
update public.conversations set last_message_at = null where kind = 'zentral';
delete from public.tasks;
delete from public.teams;
delete from public.ai_actions;
delete from public.ai_messages;
delete from public.ai_conversations;
delete from public.ai_usage;
delete from public.ai_user_limits;
update public.ai_lock set holder = null, expires_at = null where id;
update public.ai_settings set signalpult_code = null, quota_blocked_until = null, quota_message = null, updated_by = null where id;
delete from public.orders;
delete from public.events;
delete from public.items;
delete from public.locations;
delete from public.invitations;
delete from auth.users where email like 'e2e-%@test.invalid';
alter table public.audit_log disable trigger audit_log_immutable;
delete from public.audit_log;
alter table public.audit_log enable trigger audit_log_immutable;
alter sequence public.member_number_seq restart with 1;
alter sequence public.inventory_number_seq restart with 1;
alter sequence public.order_number_seq restart with 1;
alter sequence public.task_number_seq restart with 1;
commit;
