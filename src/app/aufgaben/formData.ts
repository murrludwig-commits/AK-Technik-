import { createClient } from "@/lib/supabase/server";

/** Auswahllisten für das Aufgabenformular. */
export async function loadTaskFormOptions() {
  const supabase = await createClient();
  const [{ data: types }, { data: members }, { data: teams }, { data: orders }] = await Promise.all([
    supabase.from("task_types").select("id, name").order("sort").order("name"),
    supabase.rpc("active_members"),
    supabase.from("teams").select("id, name").order("name"),
    supabase.from("orders").select("id, title, order_number").not("status", "in", "(abgeschlossen,abgebrochen)").order("starts_at", { ascending: true }).limit(200),
  ]);
  return {
    types: types ?? [],
    members: ((members ?? []) as { id: string; name: string }[]).map((m) => ({ id: m.id, name: m.name })),
    teams: teams ?? [],
    orders: (orders ?? []).map((o) => ({ id: o.id, name: `${o.order_number} · ${o.title}` })),
  };
}
