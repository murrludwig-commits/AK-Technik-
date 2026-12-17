-- Packliste pro Auftrag: reservierte Geräte einpacken und zurückbringen abhaken
-- (von Hand oder per QR-Scan), Geräte aus einer Auftragsvorlage übernehmen,
-- Meldung an Leitung und Inventar-Verantwortliche, wenn nach dem Auftrag etwas fehlt.

alter table public.reservations
  add column packed_at   timestamptz,
  add column packed_by   uuid references public.profiles(id) on delete set null,
  add column returned_at timestamptz,
  add column returned_by uuid references public.profiles(id) on delete set null;

insert into public.notification_kinds values
  ('packliste', 'Packliste: Geräte fehlen nach einem Auftrag', 45)
on conflict do nothing;

-- Darf die Packliste dieses Auftrags abhaken? (Bearbeiter oder Beteiligte)
create function public.assert_packlist(p_order uuid) returns public.orders
language plpgsql stable security definer set search_path = ''
as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order;
  if not found then raise exception 'Auftrag nicht gefunden'; end if;
  if not (public.has_permission('orders.edit') or public.is_order_member(p_order)) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  if o.status = 'abgebrochen' then raise exception 'Der Auftrag ist abgesagt'; end if;
  return o;
end;
$$;

-- Einen Schritt abhaken oder zurücknehmen. p_step: 'gepackt' | 'zurueck'.
create function public.packlist_mark(p_res uuid, p_step text, p_done boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare r public.reservations; v_name text;
begin
  select * into r from public.reservations where id = p_res and order_id is not null and cancelled_at is null for update;
  if not found then raise exception 'Gerät steht nicht auf der Packliste'; end if;
  perform public.assert_packlist(r.order_id);
  if p_step = 'gepackt' then
    if not p_done and r.returned_at is not null then raise exception 'Erst „Zurück“ zurücknehmen'; end if;
    update public.reservations set packed_at = case when p_done then coalesce(packed_at, now()) end,
           packed_by = case when p_done then coalesce(packed_by, auth.uid()) end
     where id = p_res;
  elsif p_step = 'zurueck' then
    if p_done and r.packed_at is null then raise exception 'Das Gerät wurde noch nicht als eingepackt markiert'; end if;
    update public.reservations set returned_at = case when p_done then coalesce(returned_at, now()) end,
           returned_by = case when p_done then coalesce(returned_by, auth.uid()) end
     where id = p_res;
  else
    raise exception 'Unbekannter Schritt';
  end if;
  select name into v_name from public.items where id = r.item_id;
  perform public.log_order(r.order_id, 'packliste',
    jsonb_build_object('geraet', v_name, 'schritt', p_step, 'erledigt', p_done));
end;
$$;

-- QR-/Barcode scannen: nächsten offenen Schritt dieses Geräts abhaken.
-- p_step: 'gepackt' | 'zurueck' | 'auto' (eingepackt, sonst zurück).
create function public.packlist_scan(p_order uuid, p_code text, p_step text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_item uuid; r public.reservations; v_name text; v_step text;
begin
  perform public.assert_packlist(p_order);
  select id, name into v_item, v_name from public.items
   where tag_code = lower(trim(p_code)) or inventory_number = upper(trim(p_code)) limit 1;
  if v_item is null then
    return jsonb_build_object('ok', false, 'text', 'Unbekannter Code – kein Gerät aus dem Inventar.');
  end if;
  select * into r from public.reservations
   where order_id = p_order and item_id = v_item and cancelled_at is null
   order by (packed_at is not null), (returned_at is not null) limit 1;
  if not found then
    return jsonb_build_object('ok', false, 'text', '„' || v_name || '“ steht nicht auf der Packliste dieses Auftrags.');
  end if;
  v_step := case when p_step = 'auto' then case when r.packed_at is null then 'gepackt' else 'zurueck' end else p_step end;
  if v_step = 'gepackt' and r.packed_at is not null then
    return jsonb_build_object('ok', true, 'already', true, 'text', '„' || v_name || '“ ist schon eingepackt.');
  end if;
  if v_step = 'zurueck' and r.returned_at is not null then
    return jsonb_build_object('ok', true, 'already', true, 'text', '„' || v_name || '“ ist schon zurück.');
  end if;
  perform public.packlist_mark(r.id, v_step, true);
  return jsonb_build_object('ok', true, 'step', v_step, 'text',
    '„' || v_name || '“ ' || case when v_step = 'gepackt' then 'eingepackt ✓' else 'zurückgebracht ✓' end);
end;
$$;

-- Geräte einer Auftragsvorlage in einen bestehenden Auftrag übernehmen (reservieren).
-- Bereits reservierte Geräte werden übersprungen; Konflikte werden gesammelt, nicht abgebrochen.
create function public.packlist_from_template(p_order uuid, p_template uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare t record; e jsonb; v_added int := 0; v_skipped int := 0; v_notes jsonb := '[]'::jsonb; v_name text;
begin
  perform public.assert_order_edit();
  select tp.content, ty.kind into t from public.templates tp join public.template_types ty on ty.id = tp.type_id
   where tp.id = p_template and tp.archived_at is null
     and public.has_permission('templates.use')
     and (tp.status = 'freigegeben' or tp.owner_id = auth.uid());
  if not found or t.kind <> 'auftrag' then raise exception 'Auftragsvorlage nicht gefunden'; end if;
  for e in select * from jsonb_array_elements(coalesce(t.content->'items', '[]'::jsonb)) loop
    if exists (select 1 from public.reservations where order_id = p_order and item_id = (e->>'item_id')::uuid and cancelled_at is null) then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    begin
      perform public.reserve_for_order(p_order, (e->>'item_id')::uuid, greatest(coalesce((e->>'qty')::int, 1), 1));
      v_added := v_added + 1;
    exception when others then
      select name into v_name from public.items where id = (e->>'item_id')::uuid;
      v_notes := v_notes || to_jsonb(coalesce(v_name, 'Gerät') || ': ' || sqlerrm);
    end;
  end loop;
  return jsonb_build_object('added', v_added, 'skipped', v_skipped, 'notes', v_notes);
end;
$$;

-- Nach Abschluss: eingepackte, aber nicht zurückgebrachte Geräte melden.
create function public.trg_packlist_missing() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_list text; v_n int;
begin
  if new.status = 'abgeschlossen' and old.status is distinct from 'abgeschlossen' then
    select string_agg(i.name || case when r.quantity > 1 then ' (' || r.quantity || ')' else '' end, ', ' order by i.name), count(*)
      into v_list, v_n
      from public.reservations r join public.items i on i.id = r.item_id
     where r.order_id = new.id and r.cancelled_at is null and r.packed_at is not null and r.returned_at is null;
    if v_n > 0 then
      perform public.notify(
        array(select p.id from public.profiles p where (p.status = 'active' or p.is_owner)
                and (p.id = new.lead_id or public.user_has_permission(p.id, 'inventory.edit'))),
        'packliste',
        v_n || case when v_n = 1 then ' Gerät fehlt' else ' Geräte fehlen' end || ' nach „' || new.title || '“',
        left(v_list, 400), '/auftraege/' || new.id || '#h-geraete');
      perform public.log_order(new.id, 'packliste_fehlt', jsonb_build_object('anzahl', v_n, 'geraete', v_list));
    end if;
  end if;
  return new;
end;
$$;
create trigger order_packlist_missing after update of status on public.orders
for each row execute function public.trg_packlist_missing();

do $$
declare f text;
begin
  foreach f in array array['public.packlist_mark(uuid, text, boolean)', 'public.packlist_scan(uuid, text, text)',
                           'public.packlist_from_template(uuid, uuid)']
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public.assert_packlist(uuid)', 'public.trg_packlist_missing()']
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
