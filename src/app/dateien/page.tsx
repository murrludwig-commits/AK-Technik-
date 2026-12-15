import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { FileUpload } from "@/components/files/FileUpload";
import { ActionForm } from "@/components/form/ActionForm";
import { Field, SelectField } from "@/components/form/Field";
import { can, requireUser } from "@/lib/auth";
import { requireSupabaseConfig } from "@/lib/env";
import { AREAS, fileIcon, formatSize, isArea, type Area, type UploadTarget } from "@/lib/files";
import { createClient } from "@/lib/supabase/server";
import { purgeFile, saveFolder, setQuota, shareFile, trashFile, trashFolder } from "./actions";
import { ShareFields } from "@/components/files/ShareFields";

export const metadata: Metadata = { title: "Dateien" };

type Search = Promise<{ bereich?: string; ordner?: string; team?: string; q?: string; sort?: string; ok?: string; n?: string }>;
const dt = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const FILE_COLS = "id, name, mime, size_bytes, tags, updated_at, scope, deleted_at, created_by, owner_id";

export default function FilesPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Files searchParams={searchParams} />
    </Suspense>
  );
}

interface FileRow { id: string; name: string; mime: string | null; size_bytes: number; tags: string[]; updated_at: string; scope: string; deleted_at: string | null; created_by: string | null; owner_id: string | null }
interface FolderRow { id: string; name: string; parent_id: string | null; scope: string; owner_id: string | null; team_id: string | null; created_by: string | null }

async function Files({ searchParams }: { searchParams: Search }) {
  const user = await requireUser();
  if (!can(user, "files.use") && !can(user, "files.manage")) return <NoAccess permission="files.use" />;
  const sp = await searchParams;
  const area: Area = sp.bereich && isArea(sp.bereich) ? sp.bereich : "gemeinsam";
  const folderId = sp.ordner && /^[0-9a-f-]{36}$/.test(sp.ordner) ? sp.ordner : null;
  const q = (sp.q ?? "").replace(/[,()*%\\]/g, " ").trim().slice(0, 60);
  const sort = sp.sort === "neu" || sp.sort === "groesse" ? sp.sort : "name";
  const supabase = await createClient();
  const { url, publishableKey } = requireSupabaseConfig();

  // Teams, in denen ich bin (für den Team-Bereich)
  const { data: myTeams } = await supabase.from("team_members").select("team_id, teams(name)").eq("user_id", user.id);
  const teams = (myTeams ?? []).map((t) => ({ id: t.team_id as string, name: (t.teams as unknown as { name: string } | null)?.name ?? "Team" }));
  const teamId = sp.team && teams.some((t) => t.id === sp.team) ? sp.team : teams[0]?.id ?? null;

  let folder: FolderRow | null = null;
  const crumbs: FolderRow[] = [];
  if (folderId) {
    const { data } = await supabase.from("folders").select("id, name, parent_id, scope, owner_id, team_id, created_by").eq("id", folderId).is("deleted_at", null).maybeSingle();
    folder = data as FolderRow | null;
    let cur = folder;
    while (cur) {
      crumbs.unshift(cur);
      if (!cur.parent_id || crumbs.length > 10) break;
      const { data: p } = await supabase.from("folders").select("id, name, parent_id, scope, owner_id, team_id, created_by").eq("id", cur.parent_id).maybeSingle();
      cur = p as FolderRow | null;
    }
  }

  let folders: FolderRow[] = [];
  let files: FileRow[] = [];
  const sortFiles = (list: FileRow[]) => [...list].sort((a, b) =>
    sort === "neu" ? b.updated_at.localeCompare(a.updated_at) : sort === "groesse" ? b.size_bytes - a.size_bytes : a.name.localeCompare(b.name, "de"));

  if (q) {
    const { data } = await supabase.from("files").select(FILE_COLS).is("deleted_at", null).or(`name.ilike.*${q}*,tags.cs.{${q.toLowerCase()}}`).limit(100);
    files = sortFiles((data ?? []) as FileRow[]);
  } else if (folder) {
    const [{ data: fo }, { data: fi }] = await Promise.all([
      supabase.from("folders").select("id, name, parent_id, scope, owner_id, team_id, created_by").eq("parent_id", folder.id).is("deleted_at", null).order("name"),
      supabase.from("files").select(FILE_COLS).eq("folder_id", folder.id).is("deleted_at", null).limit(500),
    ]);
    folders = (fo ?? []) as FolderRow[];
    files = sortFiles((fi ?? []) as FileRow[]);
  } else if (area === "gemeinsam" || area === "privat" || (area === "team" && teamId)) {
    let fq = supabase.from("folders").select("id, name, parent_id, scope, owner_id, team_id, created_by").is("parent_id", null).is("deleted_at", null).eq("scope", area).order("name");
    let fiq = supabase.from("files").select(FILE_COLS).is("folder_id", null).is("deleted_at", null).eq("scope", area).limit(500);
    if (area === "privat") { fq = fq.eq("owner_id", user.id); fiq = fiq.eq("owner_id", user.id); }
    if (area === "team") { fq = fq.eq("team_id", teamId!); fiq = fiq.eq("team_id", teamId!); }
    const [{ data: fo }, { data: fi }] = await Promise.all([fq, fiq]);
    folders = (fo ?? []) as FolderRow[];
    files = sortFiles((fi ?? []) as FileRow[]);
  } else if (area === "geteilt") {
    const { data: shares } = await supabase.from("file_shares").select("file_id, folder_id").eq("user_id", user.id);
    const fileIds = (shares ?? []).map((s) => s.file_id).filter(Boolean) as string[];
    const folderIds = (shares ?? []).map((s) => s.folder_id).filter(Boolean) as string[];
    const [{ data: fi }, { data: fo }] = await Promise.all([
      fileIds.length ? supabase.from("files").select(FILE_COLS).in("id", fileIds).is("deleted_at", null) : Promise.resolve({ data: [] }),
      folderIds.length ? supabase.from("folders").select("id, name, parent_id, scope, owner_id, team_id, created_by").in("id", folderIds).is("deleted_at", null) : Promise.resolve({ data: [] }),
    ]);
    files = sortFiles((fi ?? []) as FileRow[]);
    folders = (fo ?? []) as FolderRow[];
  } else if (area === "favoriten") {
    const { data: fav } = await supabase.from("file_favorites").select("file_id").eq("user_id", user.id);
    const ids = (fav ?? []).map((f) => f.file_id);
    const { data } = ids.length ? await supabase.from("files").select(FILE_COLS).in("id", ids).is("deleted_at", null) : { data: [] };
    files = sortFiles((data ?? []) as FileRow[]);
  } else if (area === "papierkorb") {
    const { data } = await supabase.from("files").select(FILE_COLS).not("deleted_at", "is", null).or(`created_by.eq.${user.id},owner_id.eq.${user.id}`).order("deleted_at", { ascending: false }).limit(200);
    files = (data ?? []) as FileRow[];
  }

  // Speicher
  const { data: ov } = await supabase.rpc("storage_overview");
  const s = (ov ?? {}) as { mine_bytes: number; mine_limit_mb: number | null; max_file_mb: number; total_mb: number; used_bytes: number | null };
  const minePct = s.mine_limit_mb ? Math.min(100, Math.round((s.mine_bytes / (s.mine_limit_mb * 1048576)) * 100)) : 0;
  const totalPct = s.used_bytes !== null && s.used_bytes !== undefined ? Math.min(100, Math.round((s.used_bytes / (s.total_mb * 1048576)) * 100)) : null;
  const { data: quotas } = user.isOwner ? await supabase.rpc("file_quota_list") : { data: null };
  const { data: members } = await supabase.rpc("active_members");

  const here = folder ?? null;
  const target: UploadTarget | null = here
    ? { folderId: here.id }
    : area === "gemeinsam" ? { scope: "gemeinsam" } : area === "privat" ? { scope: "privat" } : area === "team" && teamId ? { scope: "team", teamId } : null;
  const link = (o: Record<string, string>) => `/dateien?${new URLSearchParams({ bereich: area, ...(teamId && area === "team" ? { team: teamId } : {}), ...o })}`;
  const currentArea = here ? here.scope : area;
  const canEditFolder = (f: FolderRow) => f.scope !== "gemeinsam" || f.created_by === user.id || can(user, "files.manage");
  const notices: Record<string, string> = {
    "ordner-papierkorb": `Ordner entfernt, ${sp.n ?? 0} Datei(en) liegen im Papierkorb.`,
    geloescht: "Endgültig gelöscht.", wiederhergestellt: "Wiederhergestellt.",
  };

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>Cloud-Speicher</p>
          <h1 className="page-title">Dateien</h1>
        </div>
      </header>
      {sp.ok && notices[sp.ok] && <p role="status" className="notice notice--ok">{notices[sp.ok]}</p>}

      <nav aria-label="Bereiche" className="tabs" style={{ flexWrap: "wrap" }}>
        {AREAS.map((a) => <Link key={a.key} href={`/dateien?bereich=${a.key}`} aria-current={!here && !q && area === a.key ? "page" : undefined}>{a.label}</Link>)}
      </nav>

      <form className="toolbar" role="search" aria-label="Dateien suchen">
        <input type="hidden" name="bereich" value={area} />
        <div className="field" style={{ flex: "1 1 220px" }}>
          <label htmlFor="q">Suche (Name oder Schlagwort)</label>
          <input id="q" name="q" type="search" defaultValue={q} />
        </div>
        <div className="field">
          <label htmlFor="sort">Sortierung</label>
          <select id="sort" name="sort" defaultValue={sort}>
            <option value="name">Name</option>
            <option value="neu">Zuletzt geändert</option>
            <option value="groesse">Größe</option>
          </select>
        </div>
        <button className="btn" type="submit">Anwenden</button>
      </form>

      {area === "team" && !here && !q && (
        teams.length === 0
          ? <p className="muted">Du bist noch in keinem Team. Teams verwaltest du unter Aufgaben → Teams.</p>
          : <nav aria-label="Team wählen" className="tabs">{teams.map((t) => <Link key={t.id} href={`/dateien?bereich=team&team=${t.id}`} aria-current={t.id === teamId ? "page" : undefined}>{t.name}</Link>)}</nav>
      )}

      <section className="card" aria-labelledby="h-list">
        {!q && <div className="crumbs">
          <Link href={`/dateien?bereich=${currentArea === "team" ? "team" : currentArea}`}>{AREAS.find((a) => a.key === currentArea)?.label ?? "Dateien"}</Link>
          {crumbs.map((c) => <span key={c.id}>› <Link href={`/dateien?ordner=${c.id}`}>{c.name}</Link></span>)}
        </div>}
        <h2 id="h-list" className="card__title">{q ? `Suchergebnisse für „${q}“` : here ? here.name : AREAS.find((a) => a.key === area)?.label}</h2>

        {target && !q && area !== "papierkorb" && <FileUpload target={target} supabaseUrl={url} supabaseKey={publishableKey} />}

        {folders.length === 0 && files.length === 0 && <p className="muted">{area === "papierkorb" ? "Der Papierkorb ist leer." : "Hier liegen noch keine Dateien."}</p>}
        <ul className="filegrid">
          {folders.map((f) => (
            <li key={f.id} className="filerow">
              <span className="filerow__icon" aria-hidden="true">📁</span>
              <Link className="filerow__name" href={`/dateien?ordner=${f.id}`}>{f.name}</Link>
              <span className="filerow__side">Ordner</span>
            </li>
          ))}
          {files.map((f) => (
            <li key={f.id} className="filerow">
              <span className="filerow__icon" aria-hidden="true">{fileIcon(f.mime, f.name)}</span>
              <Link className="filerow__name" href={`/dateien/datei/${f.id}`}>{f.name}</Link>
              <span className="filerow__side">{formatSize(f.size_bytes)}<br />{dt.format(new Date(f.deleted_at ?? f.updated_at))}</span>
              <span className="filerow__meta">
                {f.tags.map((t) => <span key={t} className="tag">{t}</span>)}
                {area === "papierkorb" && (
                  <span style={{ display: "inline-flex", gap: 6, marginTop: 6 }}>
                    <ActionForm action={trashFile} submitLabel="Wiederherstellen" pendingLabel="…" variant="secondary" className="form">
                      <input type="hidden" name="file_id" value={f.id} /><input type="hidden" name="restore" value="1" />
                      <input type="hidden" name="back" value="/dateien?bereich=papierkorb&ok=wiederhergestellt" />
                    </ActionForm>
                    <ActionForm action={purgeFile} submitLabel="Endgültig löschen" pendingLabel="…" variant="danger" className="form">
                      <input type="hidden" name="file_id" value={f.id} />
                    </ActionForm>
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {(target || here) && !q && area !== "papierkorb" && (
        <div className="grid">
          {target && (
            <section className="card" aria-labelledby="h-newdir">
              <h2 id="h-newdir" className="card__title">Neuer Ordner</h2>
              <ActionForm action={saveFolder} submitLabel="Ordner anlegen" variant="secondary">
                {here ? <input type="hidden" name="parent_id" value={here.id} /> : <input type="hidden" name="scope" value={area} />}
                {!here && area === "team" && teamId && <input type="hidden" name="team_id" value={teamId} />}
                <Field label="Name" name="name" required maxLength={80} />
              </ActionForm>
            </section>
          )}
          {here && canEditFolder(here) && (
            <section className="card" aria-labelledby="h-dir">
              <h2 id="h-dir" className="card__title">Ordner „{here.name}“</h2>
              <ActionForm action={saveFolder} submitLabel="Umbenennen" variant="secondary">
                <input type="hidden" name="folder_id" value={here.id} />
                <Field label="Neuer Name" name="name" required maxLength={80} defaultValue={here.name} />
              </ActionForm>
              {(here.scope !== "privat" || here.owner_id === user.id) && (
                <ActionForm action={shareFile} submitLabel="Ordner freigeben" variant="secondary">
                  <input type="hidden" name="folder_id" value={here.id} />
                  <ShareFields members={(members ?? []) as { id: string; name: string }[]} teams={teams} self={user.id} />
                </ActionForm>
              )}
              <ActionForm action={trashFolder} submitLabel="Ordner in den Papierkorb" variant="danger">
                <input type="hidden" name="folder_id" value={here.id} />
                <input type="hidden" name="back" value={here.parent_id ? `/dateien?ordner=${here.parent_id}` : link({})} />
              </ActionForm>
            </section>
          )}
        </div>
      )}

      <section className="card" aria-labelledby="h-speicher">
        <h2 id="h-speicher" className="card__title">Speicher</h2>
        <p style={{ margin: 0 }}>Meine privaten Dateien: <strong>{formatSize(s.mine_bytes) || "0 B"}</strong> {s.mine_limit_mb ? `von ${s.mine_limit_mb} MB` : "(unbegrenzt)"} · höchstens {s.max_file_mb} MB pro Datei</p>
        {s.mine_limit_mb ? <div className={`meter${minePct >= 80 ? " is-warn" : ""}`} aria-label={`${minePct} % belegt`}><div style={{ width: `${minePct}%` }} /></div> : null}
        {minePct >= 80 && <p className="notice notice--error">Dein Speicher ist zu {minePct} % belegt. Lösche nicht mehr benötigte Dateien und leere den Papierkorb.</p>}
        {totalPct !== null && (
          <>
            <p style={{ margin: "8px 0 0" }}>Ganzer AK (alle Dateien, Fotos und Chat-Anhänge): <strong>{formatSize(s.used_bytes ?? 0) || "0 B"}</strong> von {s.total_mb} MB</p>
            <div className={`meter${totalPct >= 80 ? " is-warn" : ""}`} aria-label={`${totalPct} % belegt`}><div style={{ width: `${totalPct}%` }} /></div>
            {totalPct >= 80 && <p className="notice notice--error">Der Gesamtspeicher ist zu {totalPct} % belegt.</p>}
          </>
        )}
        {user.isOwner && (quotas ?? []).length > 0 && (
          <details>
            <summary style={{ cursor: "pointer" }}>Speichergrenzen pro Person (nur Owner)</summary>
            <ul className="list">
              {((quotas ?? []) as { user_id: string; name: string; used_bytes: number; limit_mb: number | null; custom: boolean }[]).map((qq) => (
                <li key={qq.user_id} className="list__row" style={{ flexWrap: "wrap" }}>
                  <span>{qq.name || "Ohne Namen"}: {formatSize(qq.used_bytes) || "0 B"} / {qq.limit_mb === null ? "unbegrenzt" : `${qq.limit_mb} MB`}{qq.custom ? " (individuell)" : ""}</span>
                  <ActionForm action={setQuota} submitLabel="Setzen" pendingLabel="…" variant="secondary" className="form form--inline">
                    <input type="hidden" name="user_id" value={qq.user_id} />
                    <SelectField label="Grenze" name="mode" defaultValue={qq.custom ? (qq.limit_mb === null ? "unbegrenzt" : "zahl") : "standard"}>
                      <option value="standard">Standard</option><option value="zahl">Eigene Zahl</option><option value="unbegrenzt">Unbegrenzt</option>
                    </SelectField>
                    <Field label="MB" name="limit_mb" type="number" min={0} max={100000} defaultValue={qq.limit_mb === null ? "" : String(qq.limit_mb)} />
                  </ActionForm>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
    </>
  );
}
