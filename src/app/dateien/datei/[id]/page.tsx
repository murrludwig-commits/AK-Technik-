import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { PageSkeleton } from "@/components/PageSkeleton";
import { FileUpload } from "@/components/files/FileUpload";
import { ShareFields } from "@/components/files/ShareFields";
import { ActionForm } from "@/components/form/ActionForm";
import { Field, SelectField } from "@/components/form/Field";
import { requireUser } from "@/lib/auth";
import { requireSupabaseConfig } from "@/lib/env";
import { fileIcon, formatSize, previewKind } from "@/lib/files";
import { requestOrigin } from "@/lib/origin";
import { qrSvg } from "@/lib/qr";
import { createClient } from "@/lib/supabase/server";
import { copyFile, moveFile, purgeFile, restoreVersion, shareFile, toggleFavorite, trashFile, unshare, updateFile } from "../../actions";

export const metadata: Metadata = { title: "Datei" };

const dt = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const AREA: Record<string, string> = { gemeinsam: "Gemeinsam (ganzer AK)", privat: "Privat", team: "Team", anhang: "Anhang" };
const HIST: Record<string, string> = {
  hochgeladen: "hochgeladen", neue_version: "neue Version hochgeladen", umbenannt: "umbenannt", verschoben: "verschoben",
  papierkorb: "in den Papierkorb gelegt", wiederhergestellt: "wiederhergestellt", freigegeben: "freigegeben",
  freigabe_entfernt: "Freigabe widerrufen", version_aktiviert: "ältere Version wiederhergestellt",
};

export default function FilePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string }> }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <FileDetail params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function FileDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { ok: okParam } = await searchParams;
  const supabase = await createClient();
  const { data: f } = await supabase.from("files").select("*").eq("id", id).maybeSingle();
  if (!f) notFound();
  const [{ data: versions }, { data: history }, { data: shares }, { data: fav }, { data: canEdit }, { data: members }, { data: myTeams }, { data: folders }] = await Promise.all([
    supabase.from("file_versions").select("id, version, path, size_bytes, status, uploaded_by, created_at").eq("file_id", id).eq("status", "aktiv").order("version", { ascending: false }),
    supabase.from("file_history").select("id, occurred_at, actor_id, kind").eq("file_id", id).order("occurred_at", { ascending: false }).limit(30),
    supabase.from("file_shares").select("id, user_id, team_id, can_edit, expires_at").eq("file_id", id),
    supabase.from("file_favorites").select("file_id").eq("file_id", id).eq("user_id", user.id).maybeSingle(),
    supabase.rpc("can_edit_file", { p_file: id }),
    supabase.rpc("active_members"),
    supabase.from("team_members").select("team_id, teams(name)").eq("user_id", user.id),
    supabase.from("folders").select("id, name, scope").is("deleted_at", null).in("scope", ["gemeinsam", "privat"]).order("name").limit(200),
  ]);
  const editable = Boolean(canEdit);
  const current = (versions ?? []).find((v) => v.id === f.current_version_id) ?? (versions ?? [])[0];
  const paths = (versions ?? []).map((v) => v.path);
  const { data: signed } = paths.length ? await supabase.storage.from("files").createSignedUrls(paths, 3600) : { data: [] };
  const urlOf = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
  const { data: dl } = current ? await supabase.storage.from("files").createSignedUrl(current.path, 3600, { download: f.name }) : { data: null };
  const kind = previewKind(f.mime, f.name);
  let textPreview = "";
  if (kind === "text" && current) {
    const { data: blob } = await supabase.storage.from("files").download(current.path);
    if (blob) textPreview = (await blob.text()).slice(0, 100_000);
  }
  const names = new Map(((members ?? []) as { id: string; name: string }[]).map((m) => [m.id, m.name]));
  const teams = (myTeams ?? []).map((t) => ({ id: t.team_id as string, name: (t.teams as unknown as { name: string } | null)?.name ?? "Team" }));
  const teamName = (tid: string) => teams.find((t) => t.id === tid)?.name ?? "Team";
  const { url, publishableKey } = requireSupabaseConfig();
  const qr = await qrSvg(`${await requestOrigin()}/dateien/datei/${id}`, 160);
  const parent = f.order_id ? { href: `/auftraege/${f.order_id}`, label: "Zum Auftrag" } : f.task_id ? { href: `/aufgaben/${f.task_id}`, label: "Zur Aufgabe" }
    : f.item_id ? { href: `/inventar/${f.item_id}`, label: "Zum Gerät" } : f.event_id ? { href: `/kalender/${f.event_id}`, label: "Zum Termin" }
    : { href: f.folder_id ? `/dateien?ordner=${f.folder_id}` : `/dateien?bereich=${f.scope}`, label: "Zum Ordner" };
  const canShare = editable && (f.scope !== "privat" || f.owner_id === user.id);

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/dateien">Dateien</Link> · <Link href={parent.href}>{parent.label}</Link></p>
          <h1 className="page-title" style={{ overflowWrap: "anywhere" }}>{fileIcon(f.mime, f.name)} {f.name}</h1>
          <p className="muted" style={{ margin: 0 }}>{AREA[f.scope]} · {formatSize(f.size_bytes)} · geändert {dt.format(new Date(f.updated_at))}{f.deleted_at ? " · im Papierkorb" : ""}</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {dl?.signedUrl && <a className="btn btn--primary" href={dl.signedUrl}>Herunterladen</a>}
          <ActionForm action={toggleFavorite} submitLabel={fav ? "★ Favorit" : "☆ Favorit"} pendingLabel="…" variant="secondary" className="form">
            <input type="hidden" name="file_id" value={id} /><input type="hidden" name="on" value={fav ? "0" : "1"} />
          </ActionForm>
        </div>
      </header>
      {okParam === "kopie" && <p role="status" className="notice notice--ok">Kopie angelegt.</p>}
      {f.deleted_at && editable && (
        <div className="notice notice--error" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          Diese Datei liegt im Papierkorb.
          <ActionForm action={trashFile} submitLabel="Wiederherstellen" variant="secondary" className="form"><input type="hidden" name="file_id" value={id} /><input type="hidden" name="restore" value="1" /></ActionForm>
          <ActionForm action={purgeFile} submitLabel="Endgültig löschen" variant="danger" className="form"><input type="hidden" name="file_id" value={id} /><input type="hidden" name="back" value="/dateien?bereich=papierkorb&ok=geloescht" /></ActionForm>
        </div>
      )}

      <section className="preview" aria-label="Vorschau">
        {current && kind === "bild" && urlOf.get(current.path) && (
          // eslint-disable-next-line @next/next/no-img-element -- kurzlebiger, signierter Link aus dem privaten Speicher
          <img src={urlOf.get(current.path)!} alt={f.name} />
        )}
        {current && kind === "pdf" && urlOf.get(current.path) && <iframe src={urlOf.get(current.path)!} title={`Vorschau ${f.name}`} />}
        {current && kind === "audio" && urlOf.get(current.path) && <audio controls src={urlOf.get(current.path)!} style={{ width: "100%" }} />}
        {current && kind === "video" && urlOf.get(current.path) && <video controls src={urlOf.get(current.path)!} />}
        {kind === "text" && <pre>{textPreview || "(leer)"}</pre>}
        {kind === "keine" && <p className="muted" style={{ padding: 16, margin: 0 }}>Für diese Dateiart gibt es keine Vorschau im Browser (z. B. Word, Excel, PowerPoint, ZIP). Bitte herunterladen.</p>}
      </section>

      <div className="grid">
        <section className="card" aria-labelledby="h-info">
          <h2 id="h-info" className="card__title">Angaben</h2>
          {f.description && <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{f.description}</p>}
          <p style={{ margin: 0 }}>{(f.tags as string[]).map((t) => <span key={t} className="tag">{t}</span>)}</p>
          {editable && !f.deleted_at && (
            <ActionForm action={updateFile} submitLabel="Speichern" variant="secondary">
              <input type="hidden" name="file_id" value={id} />
              <Field label="Name" name="name" required maxLength={160} defaultValue={f.name} />
              <div className="field"><label htmlFor="description">Beschreibung</label><textarea id="description" name="description" rows={2} maxLength={1000} defaultValue={f.description} /></div>
              <Field label="Schlagwörter (mit Komma getrennt)" name="tags" defaultValue={(f.tags as string[]).join(", ")} />
            </ActionForm>
          )}
        </section>

        <section className="card" aria-labelledby="h-qr">
          <h2 id="h-qr" className="card__title">Per QR-Code öffnen</h2>
          <div role="img" aria-label={`QR-Code für ${f.name}`} style={{ width: 160, background: "#fff", borderRadius: 8 }} dangerouslySetInnerHTML={{ __html: qr }} />
          <p className="muted" style={{ fontSize: 13, margin: 0 }}>Öffnet diese Datei – nur für Personen, die sie sehen dürfen.</p>
        </section>
      </div>

      {editable && !f.deleted_at && (
        <section className="card" aria-labelledby="h-new">
          <h2 id="h-new" className="card__title">Neue Version hochladen</h2>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>Die bisherige Version bleibt erhalten und kann wiederhergestellt werden.</p>
          <FileUpload fileId={id} target={{}} multiple={false} label="Neue Version wählen" supabaseUrl={url} supabaseKey={publishableKey} />
        </section>
      )}

      <div className="grid">
        <section className="card" aria-labelledby="h-ver">
          <h2 id="h-ver" className="card__title">Versionen</h2>
          <ul className="list">
            {(versions ?? []).map((v) => (
              <li key={v.id} className="list__row" style={{ flexWrap: "wrap" }}>
                <span>Version {v.version} · {formatSize(v.size_bytes)} · {dt.format(new Date(v.created_at))} · {names.get(v.uploaded_by ?? "") ?? "Mitglied"}{v.id === f.current_version_id ? " (aktuell)" : ""}</span>
                <span style={{ display: "flex", gap: 6 }}>
                  {urlOf.get(v.path) && <a className="btn btn--small" href={urlOf.get(v.path)!}>Öffnen</a>}
                  {editable && v.id !== f.current_version_id && (
                    <ActionForm action={restoreVersion} submitLabel="Wiederherstellen" pendingLabel="…" variant="secondary" className="form">
                      <input type="hidden" name="file_id" value={id} /><input type="hidden" name="version_id" value={v.id} />
                    </ActionForm>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="card" aria-labelledby="h-share">
          <h2 id="h-share" className="card__title">Freigaben</h2>
          {(shares ?? []).length === 0 ? <p className="muted">Nicht einzeln freigegeben.</p> : (
            <ul className="list">
              {(shares ?? []).map((s) => (
                <li key={s.id} className="list__row" style={{ flexWrap: "wrap" }}>
                  <span>{s.user_id ? names.get(s.user_id) ?? "Mitglied" : `Team ${teamName(s.team_id!)}`} · {s.can_edit ? "bearbeiten" : "ansehen"}{s.expires_at ? ` · bis ${dt.format(new Date(s.expires_at))}` : ""}</span>
                  {editable && <ActionForm action={unshare} submitLabel="Widerrufen" pendingLabel="…" variant="danger" className="form"><input type="hidden" name="share_id" value={s.id} /></ActionForm>}
                </li>
              ))}
            </ul>
          )}
          {canShare && !f.deleted_at && (
            <ActionForm action={shareFile} submitLabel="Freigeben" variant="secondary">
              <input type="hidden" name="file_id" value={id} />
              <ShareFields members={(members ?? []) as { id: string; name: string }[]} teams={teams} self={user.id} />
            </ActionForm>
          )}
        </section>
      </div>

      {editable && !f.deleted_at && (
        <section className="card" aria-labelledby="h-actions">
          <h2 id="h-actions" className="card__title">Verschieben, kopieren, löschen</h2>
          <div className="form__row">
            {f.scope !== "anhang" && (
              <ActionForm action={moveFile} submitLabel="Verschieben" variant="secondary">
                <input type="hidden" name="file_id" value={id} />
                <SelectField label="Ziel" name="target" required defaultValue="">
                  <option value="" disabled>– Ziel wählen –</option>
                  <option value="gemeinsam">Gemeinsam (oberste Ebene)</option>
                  <option value="privat">Meine Dateien (oberste Ebene)</option>
                  {(folders ?? []).map((d) => <option key={d.id} value={`f:${d.id}`}>{d.scope === "privat" ? "Privat" : "Gemeinsam"} › {d.name}</option>)}
                </SelectField>
              </ActionForm>
            )}
            <ActionForm action={copyFile} submitLabel="Kopie anlegen" variant="secondary"><input type="hidden" name="file_id" value={id} /></ActionForm>
            <ActionForm action={trashFile} submitLabel="In den Papierkorb" variant="danger">
              <input type="hidden" name="file_id" value={id} /><input type="hidden" name="back" value={parent.href} />
            </ActionForm>
          </div>
        </section>
      )}

      <section className="card" aria-labelledby="h-hist">
        <h2 id="h-hist" className="card__title">Verlauf</h2>
        <ul className="list">
          {(history ?? []).map((h) => (
            <li key={h.id} className="list__row"><span>{HIST[h.kind] ?? h.kind} – {names.get(h.actor_id ?? "") ?? "Mitglied"}</span><span className="muted" style={{ fontSize: 13 }}>{dt.format(new Date(h.occurred_at))}</span></li>
          ))}
        </ul>
      </section>
    </>
  );
}
