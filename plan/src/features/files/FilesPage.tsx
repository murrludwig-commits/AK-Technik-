import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import {
  ChevronRight,
  Download,
  FilePlus2,
  FileText,
  Folder as FolderIcon,
  FolderOpen,
  FolderPlus,
  History,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Pencil,
  RotateCcw,
  Save,
  Search,
  Share2,
  Sparkles,
  Star,
  Tags,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { db, uid } from "../../lib/db";
import { touchRecent } from "../../lib/settings";
import type { FileItem, Folder } from "../../lib/types";
import { FILE_KINDS, addFile, createDocx, fileKind, folderPath, isEditableText, restoreVersion, saveNewVersion, trashFiles, updateFileMeta } from "../../lib/files";
import { downloadBlob, pickFiles, shareBlob } from "../../lib/download";
import { formatBytes } from "../../lib/backup";
import { formatDateTime } from "../../lib/dates";
import { toast, toastError } from "../../lib/toast";
import { aiStatus } from "../../lib/ai/providers";
import { aiAnalyzeFile, type FileSuggestion } from "../../lib/ai/files";
import { EmptyState, Field, Modal, Notice, PageHeader, Segmented, Spinner, TagInput, cx, useConfirm, useOnline } from "../../components/ui";
import { CategoryManager } from "../events/shared";

export default function FilesPage() {
  const [params, setParams] = useSearchParams();
  const confirm = useConfirm();
  const online = useOnline();
  const files = useLiveQuery(() => db.files.filter((f) => !f.deletedAt).toArray(), [], []);
  const folders = useLiveQuery(() => db.folders.toArray(), [], []);
  const events = useLiveQuery(() => db.events.filter((e) => !e.deletedAt).toArray(), [], []);
  const cats = useLiveQuery(() => db.categories.where("scope").equals("file").toArray(), [], []);
  const [folder, setFolder] = useState<string | null | "all">("all");
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const [tag, setTag] = useState("");
  const [cat, setCat] = useState("");
  const [eventId, setEventId] = useState("");
  const [layout, setLayout] = useState<"list" | "grid">("list");
  const [createOpen, setCreateOpen] = useState(false);
  const [catOpen, setCatOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [sortBusy, setSortBusy] = useState(false);
  const [sortResults, setSortResults] = useState<{ file: FileItem; s: FileSuggestion }[]>([]);
  const openId = params.get("datei");
  const open = files.find((f) => f.id === openId);

  useEffect(() => {
    if (openId) void touchRecent("file", openId);
  }, [openId]);

  const allTags = useMemo(() => [...new Set(files.flatMap((f) => f.tags))].sort(), [files]);
  const subfolders = (parent: string | null) => folders.filter((f) => f.parentId === parent).sort((a, b) => a.name.localeCompare(b.name));
  const descendants = (id: string): string[] => [id, ...folders.filter((f) => f.parentId === id).flatMap((f) => descendants(f.id))];

  const shown = useMemo(() => {
    const ql = q.toLowerCase();
    return files
      .filter((f) => folder === "all" || (folder === null ? f.folderId === null : f.folderId === folder))
      .filter((f) => !ql || [f.name, f.tags.join(" "), f.text ?? "", f.summary ?? ""].join(" ").toLowerCase().includes(ql))
      .filter((f) => !kind || fileKind(f) === kind)
      .filter((f) => !tag || f.tags.includes(tag))
      .filter((f) => !cat || f.categoryId === cat)
      .filter((f) => !eventId || f.eventIds.includes(eventId))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [files, folder, q, kind, tag, cat, eventId]);

  const upload = async (list: File[]) => {
    let n = 0;
    for (const f of list) {
      try {
        await addFile(f, f.name, { folderId: folder === "all" ? null : folder });
        n++;
      } catch (e) {
        toastError(e, f.name);
      }
    }
    if (n) toast(`${n} Datei(en) hochgeladen`, "success");
  };

  const newFolder = async (parentId: string | null) => {
    const name = await confirm({ title: "Neuer Ordner", input: { label: "Name" }, confirmLabel: "Anlegen" });
    if (typeof name !== "string") return;
    const f: Folder = { id: uid(), name, parentId };
    await db.folders.add(f);
    setFolder(f.id);
  };

  const ensureFolderPath = async (path: string): Promise<string | null> => {
    const parts = path.split("/").map((p) => p.trim()).filter(Boolean);
    let parent: string | null = null;
    for (const name of parts) {
      const all: Folder[] = await db.folders.toArray();
      let f: Folder | undefined = all.find((x) => x.parentId === parent && x.name.toLowerCase() === name.toLowerCase());
      if (!f) {
        f = { id: uid(), name, parentId: parent };
        await db.folders.add(f);
      }
      parent = f.id;
    }
    return parent;
  };

  const aiSort = async () => {
    const st = await aiStatus("documents");
    if (!st.ok) return toast(`KI nicht verfügbar: ${st.reason}`, "warning");
    const targets = shown.filter((f) => !f.tags.length || f.folderId === null).slice(0, 15);
    if (!targets.length) return toast("Keine unsortierten Dateien (ohne Ordner oder Schlagwörter) in der Ansicht.", "info");
    setSortBusy(true);
    const out: { file: FileItem; s: FileSuggestion }[] = [];
    for (const f of targets) {
      try {
        out.push({ file: f, s: await aiAnalyzeFile(f, folders) });
      } catch (e) {
        toastError(e, f.name);
      }
    }
    setSortResults(out);
    setSortBusy(false);
  };

  const applySuggestion = async (f: FileItem, s: FileSuggestion) => {
    const folderId = s.folder ? await ensureFolderPath(s.folder) : f.folderId;
    await updateFileMeta(f.id, { tags: [...new Set([...f.tags, ...s.tags])], summary: s.summary || f.summary, folderId }, "ai");
  };

  const FolderNode = ({ f, depth }: { f: Folder; depth: number }) => (
    <div>
      <div className={cx("group flex items-center gap-1 rounded-lg pr-1 text-sm", folder === f.id ? "bg-brand-50 font-medium text-brand-700 dark:bg-brand-500/15 dark:text-brand-200" : "hover:bg-slate-100 dark:hover:bg-white/5")} style={{ paddingLeft: depth * 12 + 6 }}>
        <button className="flex flex-1 items-center gap-2 truncate py-1.5" onClick={() => setFolder(f.id)} onDragOver={(e) => e.preventDefault()} onDrop={async (e) => { const id = e.dataTransfer.getData("text/ak-file"); if (id) { await updateFileMeta(id, { folderId: f.id }); toast(`Verschoben nach ${f.name}`, "success"); } }}>
          {folder === f.id ? <FolderOpen size={15} /> : <FolderIcon size={15} />} <span className="truncate">{f.name}</span>
          <span className="text-xs text-slate-400">{files.filter((x) => descendants(f.id).includes(x.folderId ?? "")).length}</span>
        </button>
        <button className="icon-btn size-6 opacity-0 group-hover:opacity-100" title="Unterordner" onClick={() => newFolder(f.id)}><FolderPlus size={13} /></button>
        <button className="icon-btn size-6 opacity-0 group-hover:opacity-100" title="Umbenennen" onClick={async () => { const n = await confirm({ title: "Ordner umbenennen", input: { label: "Name", initial: f.name }, confirmLabel: "Speichern" }); if (typeof n === "string") await db.folders.update(f.id, { name: n }); }}><Pencil size={13} /></button>
        <button
          className="icon-btn size-6 text-red-600 opacity-0 group-hover:opacity-100"
          title="Ordner löschen"
          onClick={async () => {
            const ids = descendants(f.id);
            const ok = await confirm({ title: `Ordner „${f.name}“ löschen?`, text: "Enthaltene Dateien werden nicht gelöscht, sondern nach „Ohne Ordner“ verschoben.", confirmLabel: "Löschen", danger: true });
            if (!ok) return;
            for (const file of files.filter((x) => ids.includes(x.folderId ?? ""))) await db.files.update(file.id, { folderId: null });
            await db.folders.bulkDelete(ids);
            setFolder("all");
          }}
        >
          <Trash2 size={13} />
        </button>
      </div>
      {subfolders(f.id).map((c) => <FolderNode key={c.id} f={c} depth={depth + 1} />)}
    </div>
  );

  return (
    <div
      className="animate-fade-in"
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragOver(true); } }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); setDragOver(false); void upload(Array.from(e.dataTransfer.files)); } }}
    >
      <PageHeader
        title="Dateien"
        subtitle={`${files.length} Dateien · nur lokal auf diesem Gerät gespeichert`}
        icon={<FolderOpen size={22} />}
        actions={
          <>
            <button className="btn-secondary" onClick={aiSort} disabled={sortBusy}>
              {sortBusy ? <Spinner label="KI sortiert…" /> : <><Sparkles size={16} /> KI-Sortierung</>}
            </button>
            <button className="btn-secondary" onClick={() => setCreateOpen(true)}><FilePlus2 size={16} /> Neu</button>
            <button className="btn-primary" onClick={async () => upload(await pickFiles("*/*", true))}><Upload size={16} /> Hochladen</button>
          </>
        }
      />
      {dragOver && <div className="pointer-events-none fixed inset-4 z-40 flex items-center justify-center rounded-3xl border-4 border-dashed border-brand-500 bg-brand-500/10 text-xl font-semibold text-brand-700">Dateien hier ablegen</div>}

      <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
        <div className="card h-fit p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="label mb-0">Ordner</span>
            <button className="icon-btn size-7" onClick={() => newFolder(null)} title="Neuer Ordner"><FolderPlus size={15} /></button>
          </div>
          <button className={cx("flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-sm", folder === "all" ? "bg-brand-50 font-medium text-brand-700 dark:bg-brand-500/15 dark:text-brand-200" : "hover:bg-slate-100 dark:hover:bg-white/5")} onClick={() => setFolder("all")}>
            <FileText size={15} /> Alle Dateien <span className="ml-auto text-xs text-slate-400">{files.length}</span>
          </button>
          <button className={cx("flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-sm", folder === null ? "bg-brand-50 font-medium text-brand-700 dark:bg-brand-500/15 dark:text-brand-200" : "hover:bg-slate-100 dark:hover:bg-white/5")} onClick={() => setFolder(null)}>
            <FolderIcon size={15} /> Ohne Ordner <span className="ml-auto text-xs text-slate-400">{files.filter((f) => !f.folderId).length}</span>
          </button>
          {subfolders(null).map((f) => <FolderNode key={f.id} f={f} depth={0} />)}
          <button className="btn-ghost mt-3 w-full text-xs" onClick={() => setCatOpen(true)}><Tags size={14} /> Kategorien verwalten</button>
        </div>

        <div className="min-w-0 space-y-3">
          <div className="card flex flex-wrap items-center gap-2 p-3">
            <div className="relative min-w-48 flex-1">
              <Search size={16} className="absolute top-1/2 left-3 -translate-y-1/2 text-slate-400" />
              <input className="input pl-9" placeholder="Name, Schlagwort oder Inhalt…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <select className="input w-auto" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">Alle Typen</option>
              {[...FILE_KINDS.map((k) => k.label), "Sonstige"].map((k) => <option key={k}>{k}</option>)}
            </select>
            <select className="input w-auto" value={tag} onChange={(e) => setTag(e.target.value)}>
              <option value="">Alle Schlagwörter</option>
              {allTags.map((t) => <option key={t}>{t}</option>)}
            </select>
            <select className="input w-auto" value={cat} onChange={(e) => setCat(e.target.value)}>
              <option value="">Alle Kategorien</option>
              {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select className="input w-auto" value={eventId} onChange={(e) => setEventId(e.target.value)}>
              <option value="">Alle Veranstaltungen</option>
              {events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
            <Segmented size="sm" value={layout} onChange={setLayout} options={[{ value: "list", label: <List size={15} /> }, { value: "grid", label: <LayoutGrid size={15} /> }]} />
          </div>

          {sortResults.length > 0 && (
            <div className="card space-y-2 p-4">
              <div className="flex items-center justify-between">
                <h3 className="panel-title">Vorschläge der KI-Sortierung</h3>
                <div className="flex gap-2">
                  <button className="btn-primary min-h-8" onClick={async () => { for (const r of sortResults) await applySuggestion(r.file, r.s); setSortResults([]); toast("Alle Vorschläge übernommen (im Verlauf rückgängig machbar)", "success"); }}>Alle übernehmen</button>
                  <button className="btn-ghost min-h-8" onClick={() => setSortResults([])}>Verwerfen</button>
                </div>
              </div>
              {sortResults.map((r) => (
                <div key={r.file.id} className="rounded-xl border border-slate-200 p-3 text-sm dark:border-white/10">
                  <div className="font-medium">{r.file.name}</div>
                  <div className="text-xs text-slate-500">→ {r.s.folder || "kein Ordner"} · {r.s.tags.join(", ")}</div>
                  {r.s.summary && <p className="mt-1 text-slate-600 dark:text-slate-300">{r.s.summary}</p>}
                </div>
              ))}
            </div>
          )}

          {shown.length === 0 ? (
            <EmptyState icon={<FolderOpen size={36} />} title={files.length ? "Keine Treffer" : "Noch keine Dateien"} text="PDF, Word, Excel, PowerPoint, Texte und Bilder hochladen – oder per Ziehen & Ablegen." action={<button className="btn-primary" onClick={async () => upload(await pickFiles("*/*", true))}><Upload size={16} /> Hochladen</button>} />
          ) : layout === "list" ? (
            <div className="card divide-y divide-slate-100 dark:divide-white/5">
              {shown.map((f) => (
                <button key={f.id} draggable onDragStart={(e) => e.dataTransfer.setData("text/ak-file", f.id)} onClick={() => setParams({ datei: f.id })} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-white/[0.03]">
                  <FileTypeIcon f={f} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 truncate text-sm font-medium">{f.favorite && <Star size={12} className="fill-amber-400 text-amber-400" />}{f.name}</div>
                    <div className="truncate text-xs text-slate-500">
                      {fileKind(f)} · {formatBytes(f.size)} · v{f.version} · {formatDateTime(f.updatedAt)}
                      {f.folderId && ` · ${folderPath(folders, f.folderId)}`}
                    </div>
                  </div>
                  <div className="hidden flex-wrap justify-end gap-1 md:flex">{f.tags.slice(0, 4).map((t) => <span key={t} className="chip">{t}</span>)}</div>
                  <ChevronRight size={16} className="text-slate-400" />
                </button>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {shown.map((f) => (
                <button key={f.id} onClick={() => setParams({ datei: f.id })} className="card overflow-hidden text-left transition hover:-translate-y-0.5">
                  <Thumb f={f} />
                  <div className="p-2.5">
                    <div className="truncate text-sm font-medium">{f.name}</div>
                    <div className="text-xs text-slate-500">{fileKind(f)} · {formatBytes(f.size)}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {open && <FileDrawer f={open} folders={folders} onClose={() => setParams({})} online={online} ensureFolderPath={ensureFolderPath} onDelete={async () => { const ok = await confirm({ title: "Datei löschen?", text: "Sie wird in den Papierkorb verschoben.", confirmLabel: "Löschen", danger: true }); if (ok) { await trashFiles([open.id]); setParams({}); toast("In den Papierkorb verschoben", "success"); } }} />}
      <CreateFileDialog open={createOpen} onClose={() => setCreateOpen(false)} folderId={folder === "all" ? null : folder} onCreated={(id) => setParams({ datei: id })} />
      <CategoryManager open={catOpen} onClose={() => setCatOpen(false)} scope="file" />
    </div>
  );
}

function FileTypeIcon({ f }: { f: FileItem }) {
  const k = fileKind(f);
  const color = { PDF: "text-red-500", Word: "text-blue-600", Excel: "text-emerald-600", PowerPoint: "text-orange-500", Text: "text-slate-500", Bild: "text-brand-500" }[k] ?? "text-slate-400";
  return k === "Bild" ? <ImageIcon size={20} className={color} /> : <FileText size={20} className={color} />;
}

function useBlobUrl(blob?: Blob) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) return;
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

function Thumb({ f }: { f: FileItem }) {
  const url = useBlobUrl(f.mime.startsWith("image/") ? f.blob : undefined);
  return (
    <div className="flex aspect-[4/3] items-center justify-center bg-slate-100 dark:bg-navy-950">
      {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : <FileTypeIcon f={f} />}
    </div>
  );
}

function FileDrawer({ f, folders, onClose, onDelete, online, ensureFolderPath }: { f: FileItem; folders: Folder[]; onClose: () => void; onDelete: () => void; online: boolean; ensureFolderPath: (p: string) => Promise<string | null> }) {
  const url = useBlobUrl(f.blob);
  const versions = useLiveQuery(() => db.fileVersions.where("fileId").equals(f.id).reverse().sortBy("version"), [f.id], []);
  const events = useLiveQuery(() => db.events.filter((e) => !e.deletedAt).toArray(), [], []);
  const cats = useLiveQuery(() => db.categories.where("scope").equals("file").toArray(), [], []);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const [ai, setAi] = useState<FileSuggestion | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const editable = isEditableText(f);

  useEffect(() => {
    setEditing(false);
    setAi(null);
  }, [f.id]);

  const startEdit = async () => {
    setText(await f.blob.text());
    setEditing(true);
  };

  const analyze = async () => {
    const st = await aiStatus("documents");
    if (!st.ok) return toast(`KI nicht verfügbar: ${st.reason}`, "warning");
    setAiBusy(true);
    try {
      setAi(await aiAnalyzeFile(f, folders));
    } catch (e) {
      toastError(e, "KI-Analyse");
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={f.name} wide footer={
      <>
        <button className="btn-ghost text-red-600" onClick={onDelete}><Trash2 size={16} /> Löschen</button>
        <button className="btn-secondary" onClick={async () => { const ok = await shareBlob(f.name, f.blob).catch(() => false); if (!ok) toast("Teilen wird hier nicht unterstützt.", "warning"); }}><Share2 size={16} /> Teilen</button>
        <button className="btn-secondary" onClick={async () => { const [nf] = await pickFiles("*/*"); if (nf) { await saveNewVersion(f.id, nf, "Neue Version hochgeladen", nf.name); toast("Neue Version gespeichert", "success"); } }}><Upload size={16} /> Neue Version</button>
        <button className="btn-primary" onClick={() => downloadBlob(f.name, f.blob)}><Download size={16} /> Herunterladen</button>
      </>
    }>
      <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
        <div className="min-w-0">
          {editing ? (
            <div className="space-y-2">
              <textarea className="input min-h-[50vh] font-mono text-sm" value={text} onChange={(e) => setText(e.target.value)} />
              <div className="flex gap-2">
                <input className="input" placeholder="Änderungsnotiz (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
                <button className="btn-primary" onClick={async () => { await saveNewVersion(f.id, new Blob([text], { type: f.mime || "text/plain" }), note || "Bearbeitet"); setEditing(false); setNote(""); toast("Gespeichert als neue Version", "success"); }}><Save size={16} /> Speichern</button>
                <button className="btn-ghost" onClick={() => setEditing(false)}><X size={16} /></button>
              </div>
            </div>
          ) : f.mime.startsWith("image/") && url ? (
            <img src={url} alt={f.name} className="max-h-[60vh] w-full rounded-xl object-contain" />
          ) : f.mime === "application/pdf" && url ? (
            <object data={url} type="application/pdf" className="h-[60vh] w-full rounded-xl border border-slate-200 dark:border-white/10">
              <p className="p-4 text-sm">PDF-Vorschau nicht verfügbar – bitte herunterladen.</p>
            </object>
          ) : f.text ? (
            <pre className="max-h-[60vh] overflow-auto rounded-xl bg-slate-50 p-4 text-xs whitespace-pre-wrap dark:bg-white/5">{f.text.slice(0, 20000)}</pre>
          ) : (
            <Notice kind="unavailable">Für diesen Dateityp gibt es keine Vorschau. Herunterladen zum Öffnen.</Notice>
          )}
          {!editing && (
            <div className="mt-3 flex flex-wrap gap-2">
              {editable ? (
                <button className="btn-secondary" onClick={startEdit}><Pencil size={16} /> In der App bearbeiten</button>
              ) : (
                <Notice kind="unavailable">
                  <strong>Bearbeiten von {fileKind(f)}-Dateien in der App: noch nicht verfügbar.</strong> Herunterladen, extern bearbeiten (z. B. Word/Excel) und über „Neue Version“ wieder hochladen – die alte Version bleibt erhalten.
                </Notice>
              )}
              <button className="btn-secondary" onClick={analyze} disabled={aiBusy || !online}>{aiBusy ? <Spinner label="KI liest…" /> : <><Sparkles size={16} /> Mit KI analysieren</>}</button>
            </div>
          )}
          {ai && (
            <div className="mt-3 space-y-2 rounded-xl border border-brand-300 p-3 text-sm dark:border-brand-500/40">
              <div className="panel-title">KI-Analyse</div>
              <p>{ai.summary}</p>
              <p className="text-xs text-slate-500">Schlagwörter: {ai.tags.join(", ") || "–"} · Ordner: {ai.folder || "–"}</p>
              {ai.issues.length > 0 && <Notice kind="warning"><ul className="ml-4 list-disc">{ai.issues.map((i, n) => <li key={n}>{i}</li>)}</ul></Notice>}
              <button className="btn-primary min-h-8" onClick={async () => { const folderId = ai.folder ? await ensureFolderPath(ai.folder) : f.folderId; await updateFileMeta(f.id, { tags: [...new Set([...f.tags, ...ai.tags])], summary: ai.summary, folderId }, "ai"); setAi(null); toast("Übernommen", "success"); }}>Vorschläge übernehmen</button>
            </div>
          )}
          {f.summary && !ai && <Notice kind="info" className="mt-3"><strong>Zusammenfassung:</strong> {f.summary}</Notice>}
        </div>

        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <button className={cx("icon-btn", f.favorite && "text-amber-500")} onClick={() => updateFileMeta(f.id, { favorite: !f.favorite })}><Star size={18} className={f.favorite ? "fill-amber-400" : ""} /></button>
            <span className="text-xs text-slate-500">{fileKind(f)} · {formatBytes(f.size)} · Version {f.version}</span>
          </div>
          <Field label="Name"><input className="input" defaultValue={f.name} onBlur={(e) => e.target.value !== f.name && updateFileMeta(f.id, { name: e.target.value })} /></Field>
          <Field label="Ordner">
            <select className="input" value={f.folderId ?? ""} onChange={(e) => updateFileMeta(f.id, { folderId: e.target.value || null })}>
              <option value="">Ohne Ordner</option>
              {folders.map((x) => <option key={x.id} value={x.id}>{folderPath(folders, x.id)}</option>)}
            </select>
          </Field>
          <Field label="Kategorie">
            <select className="input" value={f.categoryId ?? ""} onChange={(e) => updateFileMeta(f.id, { categoryId: e.target.value || undefined })}>
              <option value="">Keine</option>
              {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Schlagwörter"><TagInput value={f.tags} onChange={(tags) => updateFileMeta(f.id, { tags })} placeholder="Schlagwort" /></Field>
          <Field label="Veranstaltungen">
            <div className="space-y-1">
              {f.eventIds.map((id) => {
                const ev = events.find((e) => e.id === id);
                return (
                  <div key={id} className="flex items-center gap-2 text-sm">
                    <span className="flex-1 truncate">{ev?.name ?? "(gelöscht)"}</span>
                    <button className="icon-btn size-7" onClick={() => updateFileMeta(f.id, { eventIds: f.eventIds.filter((x) => x !== id) })}><X size={13} /></button>
                  </div>
                );
              })}
              <select
                className="input"
                value=""
                onChange={async (e) => {
                  const id = e.target.value;
                  if (!id) return;
                  await updateFileMeta(f.id, { eventIds: [...f.eventIds, id] });
                  const ev = await db.events.get(id);
                  const key = f.mime.startsWith("image/") ? "imageIds" : "documentIds";
                  if (ev && !ev[key].includes(f.id)) await db.events.put({ ...ev, [key]: [...ev[key], f.id] });
                }}
              >
                <option value="">Veranstaltung zuordnen…</option>
                {events.filter((e) => !f.eventIds.includes(e.id)).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
            </div>
          </Field>
          <div>
            <div className="label flex items-center gap-1"><History size={12} /> Versionshistorie</div>
            <div className="space-y-1 text-sm">
              <div className="rounded-lg bg-brand-50 px-2 py-1.5 dark:bg-brand-500/10">v{f.version} (aktuell) · {formatDateTime(f.updatedAt)}</div>
              {versions.map((v) => (
                <div key={v.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-white/5">
                  <span className="flex-1 truncate">v{v.version} · {formatDateTime(v.createdAt)}<span className="block text-xs text-slate-500">{v.note}</span></span>
                  <button className="icon-btn size-7" title="Herunterladen" onClick={() => downloadBlob(v.name, v.blob)}><Download size={13} /></button>
                  <button className="icon-btn size-7" title="Wiederherstellen" onClick={async () => { await restoreVersion(v.id); toast(`Version ${v.version} wiederhergestellt`, "success"); }}><RotateCcw size={13} /></button>
                </div>
              ))}
              {versions.length === 0 && <p className="text-xs text-slate-500">Keine älteren Versionen.</p>}
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function CreateFileDialog({ open, onClose, folderId, onCreated }: { open: boolean; onClose: () => void; folderId: string | null; onCreated: (id: string) => void }) {
  const [name, setName] = useState("Notiz");
  const [type, setType] = useState<"md" | "txt" | "csv" | "docx">("md");
  const [body, setBody] = useState("");
  const create = async () => {
    try {
      const fname = `${name.replace(/\.\w+$/, "")}.${type}`;
      const blob = type === "docx" ? await createDocx(name, body) : new Blob([body], { type: { md: "text/markdown", txt: "text/plain", csv: "text/csv" }[type] });
      const f = await addFile(blob, fname, { folderId });
      onClose();
      setBody("");
      onCreated(f.id);
    } catch (e) {
      toastError(e);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Neue Datei erstellen" footer={<><button className="btn-secondary" onClick={onClose}>Abbrechen</button><button className="btn-primary" onClick={create}>Erstellen</button></>}>
      <div className="space-y-3">
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Typ">
            <select className="input" value={type} onChange={(e) => setType(e.target.value as typeof type)}>
              <option value="md">Notiz (Markdown)</option>
              <option value="txt">Text</option>
              <option value="csv">Tabelle (CSV, öffnet in Excel)</option>
              <option value="docx">Word-Dokument (.docx)</option>
            </select>
          </Field>
        </div>
        <Field label="Inhalt" hint={type === "csv" ? "Spalten mit ; trennen, z. B. Gerät;Anzahl;Ort" : type === "docx" ? "Jede Zeile wird ein Absatz im Word-Dokument." : undefined}>
          <textarea className="input min-h-48 font-mono text-sm" value={body} onChange={(e) => setBody(e.target.value)} />
        </Field>
        <Notice kind="unavailable"><strong>Excel- (.xlsx) und PowerPoint-Dateien erstellen: noch nicht verfügbar.</strong> Als Ersatz: CSV-Tabelle (öffnet in Excel) bzw. Upload vorhandener Präsentationen.</Notice>
      </div>
    </Modal>
  );
}
