-- AK Info: freie Wahl des KI-Anbieters (Gemini, OpenAI, Anthropic Claude, OpenRouter).
-- Die Schlüssel liegen NUR als Umgebungsvariablen auf dem Server (Vercel), nie in der Datenbank.

alter table public.ai_settings add column provider text not null default 'gemini'
  check (provider in ('gemini', 'openai', 'anthropic', 'openrouter'));
alter table public.ai_settings drop constraint ai_settings_model_check;
alter table public.ai_settings add constraint ai_settings_model_check check (model ~ '^[A-Za-z0-9._:/\-]{2,100}$');
alter table public.ai_usage add column provider text;

create or replace function public.ai_begin_request() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare s public.ai_settings; l public.ai_lock; v_limit int; v_used int; v_id bigint;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  select * into s from public.ai_settings;
  if not s.enabled then raise exception 'AK Info ist derzeit ausgeschaltet.'; end if;
  if not public.has_permission('ai.use') then raise exception 'Keine Berechtigung (ai.use)' using errcode = '42501'; end if;
  if s.quota_blocked_until is not null and s.quota_blocked_until > now() then
    raise exception 'Das KI-Kontingent beim Anbieter ist aufgebraucht. AK Info ist bis % Uhr gesperrt.',
      to_char(s.quota_blocked_until at time zone 'Europe/Berlin', 'DD.MM. HH24:MI');
  end if;

  select * into l from public.ai_lock for update;
  if l.holder is not null and l.holder <> auth.uid() and l.expires_at > now() then
    raise exception 'AK Info wird gerade von jemand anderem benutzt. Bitte versuche es um % Uhr erneut.',
      to_char(l.expires_at at time zone 'Europe/Berlin', 'HH24:MI');
  end if;

  v_limit := public.ai_limit_for(auth.uid());
  v_used := public.ai_used_today(auth.uid());
  if v_limit is not null and v_used >= v_limit then
    raise exception 'Dein Tageslimit von % KI-Anfragen ist erreicht. Morgen geht es weiter.', v_limit;
  end if;

  update public.ai_lock set holder = auth.uid(), expires_at = now() + make_interval(mins => s.lock_minutes) where id;
  insert into public.ai_usage (user_id, model, provider) values (auth.uid(), s.model, s.provider) returning id into v_id;
  return jsonb_build_object('usage_id', v_id, 'provider', s.provider, 'model', s.model, 'name', s.assistant_name,
                            'instructions', s.instructions,
                            'remaining', case when v_limit is null then null else v_limit - v_used - 1 end);
end;
$$;

drop function public.ai_save_settings(boolean, text, text, int, text, int, boolean);
create function public.ai_save_settings(p_enabled boolean, p_name text, p_provider text, p_model text, p_daily_limit int,
                                        p_instructions text, p_lock_minutes int, p_clear_quota boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_before jsonb;
begin
  if not public.has_permission('ai.manage') then raise exception 'Keine Berechtigung (ai.manage)' using errcode = '42501'; end if;
  select to_jsonb(s) - 'updated_at' into v_before from public.ai_settings s;
  update public.ai_settings set enabled = p_enabled, assistant_name = trim(p_name), provider = p_provider, model = trim(p_model),
         daily_limit = p_daily_limit, instructions = coalesce(p_instructions, ''), lock_minutes = p_lock_minutes,
         -- Ein Anbieterwechsel hebt eine Kontingentsperre des alten Anbieters auf.
         quota_blocked_until = case when p_clear_quota or p_provider is distinct from (v_before ->> 'provider') then null else quota_blocked_until end,
         quota_message = case when p_clear_quota or p_provider is distinct from (v_before ->> 'provider') then null else quota_message end,
         updated_by = auth.uid(), updated_at = now()
   where id;
  if p_clear_quota then update public.ai_lock set holder = null, expires_at = null where id; end if;
  perform public.write_audit('ai.settings', 'ai', null, v_before,
    jsonb_build_object('aktiv', p_enabled, 'name', trim(p_name), 'anbieter', p_provider, 'modell', trim(p_model),
                       'tageslimit', p_daily_limit, 'sperre_min', p_lock_minutes));
end;
$$;
revoke all on function public.ai_save_settings(boolean, text, text, text, int, text, int, boolean) from public, anon;

create or replace function public.health_check()
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('ok', true, 'db_time', now(), 'schema_version', '20261215000013');
$$;
