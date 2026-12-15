// Entfernt Test-Fotos und Chat-Dateien über die Storage-Schnittstelle (Löschen per SQL ist nicht erlaubt).
// Aufruf: URL=<Supabase-URL> KEY=<Publishable Key> node tests/e2e/fotos-aufraeumen.mjs
import { createClient } from "@supabase/supabase-js";

async function clean(email, bucket, folders) {
  const sb = createClient(process.env.URL, process.env.KEY, { auth: { persistSession: false } });
  const { data: login, error } = await sb.auth.signInWithPassword({ email, password: "Testpasswort123" });
  if (error) return 0;
  const paths = [];
  for (const folder of await folders(sb, login.user.id)) {
    const { data: files } = await sb.storage.from(bucket).list(folder);
    for (const f of files ?? []) paths.push(`${folder}/${f.name}`);
  }
  if (paths.length) await sb.storage.from(bucket).remove(paths);
  return paths.length;
}

let n = await clean("e2e-admin@test.invalid", "inventory-photos", async (sb) => ((await sb.from("items").select("id")).data ?? []).map((i) => i.id));
for (const who of ["owner", "admin", "mitglied"]) {
  n += await clean(`e2e-${who}@test.invalid`, "avatars", async (_sb, uid) => [uid]);
}
// Chat-Dateien: je Chat der eigene Unterordner
for (const who of ["owner", "admin", "mitglied"]) {
  n += await clean(`e2e-${who}@test.invalid`, "chat-files", async (sb, uid) => ((await sb.rpc("chat_list")).data ?? []).map((c) => `${c.id}/${uid}`));
}
// Wissensablage (Ordner pro Datei)
n += await clean("e2e-owner@test.invalid", "knowledge", async (sb) => ((await sb.storage.from("knowledge").list("")).data ?? []).map((f) => f.name));
// Dateiverwaltung: Ordner pro Datei (jede Person sieht ihre lesbaren Dateien)
for (const who of ["owner", "admin", "mitglied"]) {
  n += await clean(`e2e-${who}@test.invalid`, "files", async (sb) => ((await sb.storage.from("files").list("", { limit: 1000 })).data ?? []).map((f) => f.name));
}
// Ausweis-Logos (liegen direkt im Bucket „branding“, löschen dürfen Ausweis-Verwalter)
{
  const sb = createClient(process.env.URL, process.env.KEY, { auth: { persistSession: false } });
  const { error } = await sb.auth.signInWithPassword({ email: "e2e-admin@test.invalid", password: "Testpasswort123" });
  if (!error) {
    const names = ((await sb.storage.from("branding").list("", { limit: 1000 })).data ?? []).map((f) => f.name);
    if (names.length) await sb.storage.from("branding").remove(names);
    n += names.length;
  }
}
console.log("entfernt:", n);
