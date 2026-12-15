-- Supabase blockiert UPDATE ohne WHERE über die API (safeupdate). Einzeilige Tabellen
-- ai_settings/ai_lock daher immer mit „where id“ ändern.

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
    raise exception 'Das KI-Kontingent bei Google ist aufgebraucht. AK Info ist bis % Uhr gesperrt.',
      to_char(s.quota_blocked_until at time zone 'Europe/Berlin', 'DD.MM. HH24:MI');
  end if;

  select * into l from public.ai_lock for update;  -- serialisiert gleichzeitige Anfragen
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
  insert into public.ai_usage (user_id, model) values (auth.uid(), s.model) returning id into v_id;
  return jsonb_build_object('usage_id', v_id, 'model', s.model, 'name', s.assistant_name, 'instructions', s.instructions,
                            'remaining', case when v_limit is null then null else v_limit - v_used - 1 end);
end;
$$;

create or replace function public.ai_finish_request(p_usage bigint, p_ok boolean, p_input int, p_output int, p_error text, p_quota_exhausted boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.ai_usage set ok = p_ok, input_tokens = p_input, output_tokens = p_output, error = left(p_error, 500)
   where id = p_usage and user_id = auth.uid();
  if p_quota_exhausted then
    update public.ai_settings set quota_blocked_until = now() + interval '1 hour',
           quota_message = 'Google meldet: Kontingent erschöpft (' || left(coalesce(p_error, ''), 200) || ')'
     where id;
    insert into public.audit_log (actor_id, actor_type, action, entity_type, after_data)
    values (auth.uid(), 'system', 'ai.quota_exhausted', 'ai', jsonb_build_object('fehler', left(p_error, 200)));
  end if;
end;
$$;

create or replace function public.ai_save_settings(p_enabled boolean, p_name text, p_model text, p_daily_limit int, p_instructions text, p_lock_minutes int, p_clear_quota boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_before jsonb;
begin
  if not public.has_permission('ai.manage') then raise exception 'Keine Berechtigung (ai.manage)' using errcode = '42501'; end if;
  select to_jsonb(s) - 'updated_at' into v_before from public.ai_settings s;
  update public.ai_settings set enabled = p_enabled, assistant_name = trim(p_name), model = trim(p_model),
         daily_limit = p_daily_limit, instructions = coalesce(p_instructions, ''), lock_minutes = p_lock_minutes,
         quota_blocked_until = case when p_clear_quota then null else quota_blocked_until end,
         quota_message = case when p_clear_quota then null else quota_message end,
         updated_by = auth.uid(), updated_at = now()
   where id;
  if p_clear_quota then update public.ai_lock set holder = null, expires_at = null where id; end if;
  perform public.write_audit('ai.settings', 'ai', null, v_before,
    jsonb_build_object('aktiv', p_enabled, 'name', trim(p_name), 'modell', trim(p_model), 'tageslimit', p_daily_limit, 'sperre_min', p_lock_minutes));
end;
$$;

create or replace function public.ai_force_release() returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_permission('ai.manage') then raise exception 'Keine Berechtigung (ai.manage)' using errcode = '42501'; end if;
  update public.ai_lock set holder = null, expires_at = null where id;
  perform public.write_audit('ai.lock_released', 'ai', null);
end;
$$;
