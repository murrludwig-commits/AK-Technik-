// Edge Function „backup“: Sicherung aller App-Daten erstellen, prüfen und alte Sicherungen aufräumen;
// gelöschte Einträge einer Tabelle aus einer Sicherung zurückholen.
// Aufruf: nächtlich durch die Datenbank (Header x-cron-secret) oder durch den Owner (eigenes Anmelde-Token).
import { createClient } from "jsr:@supabase/supabase-js@2";

const BUCKET = "backups";

async function gzip(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function gunzip(data: Blob): Promise<string> {
  const stream = data.stream().pipeThrough(new DecompressionStream("gzip"));
  return await new Response(stream).text();
}
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

Deno.serve(async (req: Request) => {
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: cfg, error: cfgErr } = await sb.rpc("backup_config");
  if (cfgErr || !cfg?.secret) return json({ error: "config" }, 500);

  // Wer ruft? Zeitplan (Geheimnis) oder Owner (Token)
  let ownerId: string | null = null;
  const fromCron = req.headers.get("x-cron-secret") === cfg.secret;
  if (!fromCron) {
    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: u } = token ? await sb.auth.getUser(token) : { data: { user: null } };
    if (!u?.user) return json({ error: "Nicht angemeldet" }, 401);
    const { data: prof } = await sb.from("profiles").select("is_owner").eq("id", u.user.id).maybeSingle();
    if (!prof?.is_owner) return json({ error: "Backups verwaltet nur der Owner" }, 403);
    ownerId = u.user.id;
  }

  let body: { action?: string; path?: string; table?: string } = {};
  try { body = await req.json(); } catch { /* leer */ }
  const action = body.action ?? "create";

  if (action === "restore") {
    if (!ownerId) return json({ error: "Nur der Owner kann wiederherstellen" }, 403);
    if (!body.path || !body.table || !/^[a-z_]{2,63}$/.test(body.table)) return json({ error: "Sicherung und Tabelle angeben" }, 400);
    const { data: file, error } = await sb.storage.from(BUCKET).download(body.path);
    if (error || !file) return json({ error: "Sicherung nicht gefunden" }, 404);
    const backup = JSON.parse(await gunzip(file));
    const rows = backup?.tables?.[body.table];
    if (!Array.isArray(rows)) return json({ error: "Diese Tabelle ist in der Sicherung nicht enthalten" }, 400);
    const { data, error: rErr } = await sb.rpc("backup_restore_rows", { p_table: body.table, p_rows: rows, p_by: ownerId });
    if (rErr) return json({ error: rErr.message }, 400);
    return json({ ok: true, inSicherung: rows.length, ...data });
  }

  // Sicherung erstellen
  const manual = Boolean(ownerId);
  const record = async (p: Record<string, unknown>) => sb.rpc("backup_record", { p: { manual, by: ownerId, ...p } });
  try {
    const { data: exp, error: expErr } = await sb.rpc("backup_export_internal");
    if (expErr || !exp) throw new Error(`Export fehlgeschlagen: ${expErr?.message ?? "keine Daten"}`);
    const text = JSON.stringify(exp);
    const gz = await gzip(text);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const path = `${stamp.slice(0, 7)}/ak-technik-${stamp}${manual ? "-manuell" : ""}.json.gz`;
    const { error: upErr } = await sb.storage.from(BUCKET).upload(path, gz, { contentType: "application/gzip", upsert: false });
    if (upErr) throw new Error(`Speichern fehlgeschlagen: ${upErr.message}`);

    // Prüfung: Datei neu laden, entpacken und mit den gezählten Zeilen vergleichen
    const counts = exp.counts as Record<string, number>;
    const tables = Object.keys(counts).length;
    const rows = Object.values(counts).reduce((a, b) => a + b, 0);
    let verified = false;
    let note = "";
    const { data: back } = await sb.storage.from(BUCKET).download(path);
    if (back) {
      const check = JSON.parse(await gunzip(back));
      const bad = Object.entries(counts).filter(([t, n]) => !Array.isArray(check?.tables?.[t]) || check.tables[t].length !== n).map(([t]) => t);
      verified = check?.format === "ak-technik-backup" && bad.length === 0;
      note = verified ? `Geprüft: ${tables} Tabellen, ${rows} Einträge vollständig lesbar.` : `Abweichung in: ${bad.join(", ") || "Format"}`;
    } else {
      note = "Die gespeicherte Datei konnte zur Prüfung nicht gelesen werden.";
    }
    await record({ path, size: gz.byteLength, tables, rows, counts, verified, note });

    // Aufräumen
    const { data: old } = await sb.rpc("backup_prune");
    if (Array.isArray(old) && old.length) await sb.storage.from(BUCKET).remove(old);
    return json({ ok: true, path, verified, size: gz.byteLength, rows, removed: Array.isArray(old) ? old.length : 0 });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await record({ error: message });
    return json({ error: message }, 500);
  }
});
