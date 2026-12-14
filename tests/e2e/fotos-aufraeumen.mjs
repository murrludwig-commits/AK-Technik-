import { createClient } from "@supabase/supabase-js";
const sb = createClient(process.env.URL, process.env.KEY, { auth: { persistSession: false } });
const { error: e1 } = await sb.auth.signInWithPassword({ email: "e2e-admin@test.invalid", password: "Testpasswort123" });
if (e1) throw e1;
const { data: items } = await sb.from("items").select("id, photo_path");
const paths = [];
for (const it of items ?? []) {
  const { data: files } = await sb.storage.from("inventory-photos").list(it.id);
  for (const f of files ?? []) paths.push(`${it.id}/${f.name}`);
}
if (paths.length) {
  const { error } = await sb.storage.from("inventory-photos").remove(paths);
  if (error) throw error;
}
console.log("entfernt:", paths.length);
