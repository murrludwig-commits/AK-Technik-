-- item_available verrät Bestände nur an Konten mit Inventar-Lese- oder Bearbeitungsrecht.
-- (Bearbeitungsrecht genügt, damit die Mengenprüfung in loan_item immer greift.)
create or replace function public.item_available(p_id uuid) returns int
language sql stable security definer set search_path = ''
as $$
  select case when public.has_permission('inventory.view') or public.has_permission('inventory.edit') then
    (select greatest(i.quantity - coalesce((select sum(l.quantity) from public.loans l where l.item_id = i.id and l.returned_at is null), 0), 0)::int
       from public.items i where i.id = p_id)
  end;
$$;
