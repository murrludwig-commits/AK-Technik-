-- AK Technik Center – AK Info: eigener KI-Schlüssel auf dem Gerät als Haupt-KI.
-- Jede Person trägt ihren eigenen Schlüssel (Gemini, OpenAI oder Claude) ein; er bleibt verschlüsselt
-- auf ihrem Gerät und wird nie an diesen Server geschickt. App-Befehle laufen weiterhin über den Server
-- (mit den Rechten der Person und Bestätigung). Betriebsart „geraet“ wird Standard.

alter table public.ai_settings drop constraint if exists ai_settings_mode_check;
alter table public.ai_settings add constraint ai_settings_mode_check check (mode in ('befehle', 'ki', 'geraet'));
alter table public.ai_settings alter column mode set default 'geraet';
update public.ai_settings set mode = 'geraet' where id;

create or replace function public.ai_save_extras(p_mode text, p_signalpult_code text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_permission('ai.manage') then raise exception 'Keine Berechtigung (ai.manage)' using errcode = '42501'; end if;
  if p_mode not in ('befehle', 'ki', 'geraet') then raise exception 'Ungültige Betriebsart'; end if;
  update public.ai_settings set mode = p_mode, signalpult_code = nullif(lower(trim(p_signalpult_code)), ''),
         updated_by = auth.uid(), updated_at = now()
   where id;
  perform public.write_audit('ai.extras', 'ai', null, null, jsonb_build_object('betriebsart', p_mode, 'signalpult', p_signalpult_code is not null and p_signalpult_code <> ''), '{}'::jsonb);
end;
$$;

-- Name und Owner-Anweisungen für die Geräte-KI (nur mit ai.use, nur wenn eingeschaltet)
create function public.ai_device_profile() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('mode', s.mode, 'enabled', s.enabled, 'name', s.assistant_name, 'instructions', s.instructions)
    from public.ai_settings s where public.has_permission('ai.use');
$$;
revoke all on function public.ai_device_profile() from public, anon;
grant execute on function public.ai_device_profile() to authenticated;

-- Protokoll: jede Antwort der Geräte-KI wird gezählt (ohne Inhalt, ohne Schlüssel) – für die Owner-Übersicht.
create function public.ai_log_device(p_provider text, p_model text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_permission('ai.use') then raise exception 'Keine Berechtigung (ai.use)' using errcode = '42501'; end if;
  if p_provider not in ('gemini', 'openai', 'anthropic') then raise exception 'Unbekannter Anbieter'; end if;
  perform public.write_audit('ai.device_answer', 'ai', null, null,
    jsonb_build_object('anbieter', p_provider, 'modell', left(coalesce(p_model, ''), 80)), '{}'::jsonb);
end;
$$;
revoke all on function public.ai_log_device(text, text) from public, anon;
grant execute on function public.ai_log_device(text, text) to authenticated;

create or replace function public.health_check() returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('ok', true, 'db_time', now(), 'schema_version', '20261215000021');
$$;
