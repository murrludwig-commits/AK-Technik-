import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Bell,
  Bot,
  Box,
  Check,
  Copy,
  FileText,
  ImagePlus,
  Link2,
  MapPin,
  PenTool,
  Plus,
  Search,
  Star,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { db, uid } from "../../lib/db";
import { useSettings, touchRecent } from "../../lib/settings";
import type { EventItem, Reminder } from "../../lib/types";
import { duplicateEvent, setArchived, trashEvents, updateEvent } from "../../lib/events";
import { addFile } from "../../lib/files";
import { pickFiles } from "../../lib/download";
import { formatDate, formatDateTime } from "../../lib/dates";
import { toast, toastError } from "../../lib/toast";
import { createPoster } from "../../lib/poster";
import { createFloorplan } from "../../lib/floorplan";
import { inArtifact } from "../../lib/platform";
import { Field, Notice, TagInput, cx, useAutosave, useConfirm, useOnline } from "../../components/ui";
import { EventsMap, PhaseStepper, geocode } from "./shared";

export default function EventDetail() {
  const { id = "" } = useParams();
  const ev = useLiveQuery(() => db.events.get(id), [id]);
  useEffect(() => {
    if (id) void touchRecent("event", id);
  }, [id]);
  if (ev === undefined) return <div className="card p-8">Wird geladen oder nicht vorhanden. <Link to="/veranstaltungen" className="text-brand-600">Zur Übersicht</Link></div>;
  return <EventEditor key={ev.id} initial={ev} />;
}

function Section({ title, children, actions }: { title: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <section className="card p-5">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="panel-title">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

function EventEditor({ initial }: { initial: EventItem }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const confirm = useConfirm();
  const online = useOnline();
  const { settings } = useSettings();
  const [ev, setEv] = useState<EventItem>(initial);
  const [saved, setSaved] = useState(true);
  const cats = useLiveQuery(() => db.categories.where("scope").equals("event").toArray(), [], []);
  const allEvents = useLiveQuery(() => db.events.filter((e) => !e.deletedAt).toArray(), [], []);
  const files = useLiveQuery(() => db.files.filter((f) => !f.deletedAt).toArray(), [], []);
  const posters = useLiveQuery(() => db.posters.filter((p) => p.eventId === initial.id && !p.deletedAt).toArray(), [initial.id], []);
  const plans = useLiveQuery(() => db.floorplans.filter((p) => p.eventId === initial.id && !p.deletedAt).toArray(), [initial.id], []);

  const set = (patch: Partial<EventItem>) => {
    setEv((e) => ({ ...e, ...patch }));
    setSaved(false);
  };

  useAutosave(ev, async (v) => {
    try {
      await updateEvent(v.id, v);
      setSaved(true);
    } catch (e) {
      toastError(e, "Speichern fehlgeschlagen");
    }
  });

  // Änderungen von außen (z. B. KI, Rückgängig) übernehmen, wenn lokal nichts offen ist
  const live = useLiveQuery(() => db.events.get(initial.id), [initial.id]);
  useEffect(() => {
    if (live && saved && live.updatedAt !== ev.updatedAt) setEv(live);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live]);

  const images = files.filter((f) => ev.imageIds.includes(f.id));
  const docs = files.filter((f) => ev.documentIds.includes(f.id));
  const [imgUrls, setImgUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    const urls: Record<string, string> = {};
    for (const f of images) urls[f.id] = URL.createObjectURL(f.blob);
    setImgUrls(urls);
    return () => Object.values(urls).forEach((u) => URL.revokeObjectURL(u));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [images.map((i) => i.id).join()]);

  const uploadTo = async (kind: "imageIds" | "documentIds") => {
    const list = await pickFiles(kind === "imageIds" ? "image/*" : ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.md,.csv,image/*", true);
    const ids: string[] = [];
    for (const f of list) {
      const item = await addFile(f, f.name, { eventIds: [ev.id], tags: [kind === "imageIds" ? "Bild" : "Dokument"] });
      ids.push(item.id);
    }
    if (ids.length) {
      set({ [kind]: [...ev[kind], ...ids] } as Partial<EventItem>);
      toast(`${ids.length} Datei(en) hinzugefügt`, "success");
    }
  };

  const [linkFile, setLinkFile] = useState("");
  const [linkEvent, setLinkEvent] = useState("");
  const [geoQuery, setGeoQuery] = useState("");
  const [newField, setNewField] = useState("");

  const addReminder = () => {
    const at = new Date(`${ev.date}T${ev.start || "09:00"}`);
    at.setDate(at.getDate() - 1);
    const r: Reminder = { id: uid(), at: toLocalInput(at), text: "", kind: "event", done: false };
    set({ reminders: [...ev.reminders, r] });
  };

  const linkedEvents = useMemo(() => allEvents.filter((e) => ev.linkedEventIds.includes(e.id)), [allEvents, ev.linkedEventIds]);

  const doDelete = async () => {
    const ok = await confirm({ title: "Veranstaltung löschen?", text: "Sie wird in den Papierkorb verschoben und kann wiederhergestellt werden.", confirmLabel: "Löschen", danger: true });
    if (!ok) return;
    await trashEvents([ev.id]);
    toast("In den Papierkorb verschoben", "success");
    navigate("/veranstaltungen");
  };

  const findPlace = async () => {
    const q = geoQuery || ev.location;
    if (!q) return;
    try {
      const r = await geocode(q);
      if (!r) toast("Adresse nicht gefunden", "warning");
      else {
        set({ lat: r.lat, lng: r.lng, location: ev.location || r.label });
        toast("Position gesetzt", "success");
      }
    } catch (e) {
      toastError(e);
    }
  };

  return (
    <div className="animate-fade-in space-y-4">
      {/* Kopf */}
      <div className="flex flex-wrap items-center gap-2">
        <button className="icon-btn" onClick={() => navigate(-1)} aria-label="Zurück">
          <ArrowLeft size={20} />
        </button>
        <input
          className="min-w-0 flex-1 rounded-xl bg-transparent px-2 py-1 text-2xl font-semibold outline-none focus:bg-white md:text-3xl dark:focus:bg-white/5"
          value={ev.name}
          autoFocus={params.get("neu") === "1"}
          onFocus={(e) => params.get("neu") === "1" && e.target.select()}
          onChange={(e) => set({ name: e.target.value })}
          aria-label="Name der Veranstaltung"
        />
        <span className={cx("chip", saved ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700")}>{saved ? <><Check size={12} /> Gespeichert</> : "Speichert…"}</span>
        <button className={cx("icon-btn", ev.favorite && "text-amber-500")} onClick={() => set({ favorite: !ev.favorite })} title="Favorit">
          <Star size={19} className={ev.favorite ? "fill-amber-400" : ""} />
        </button>
        <button className="icon-btn" title="Duplizieren" onClick={async () => { const c = await duplicateEvent(ev.id); toast("Dupliziert", "success"); navigate(`/veranstaltungen/${c.id}`); }}>
          <Copy size={19} />
        </button>
        <button className="icon-btn" title={ev.archived ? "Aus Archiv holen" : "Archivieren"} onClick={async () => { await setArchived([ev.id], !ev.archived); toast(ev.archived ? "Aus dem Archiv geholt" : "Archiviert", "success"); }}>
          {ev.archived ? <ArchiveRestore size={19} /> : <Archive size={19} />}
        </button>
        <button className="icon-btn text-red-600" title="Löschen" onClick={doDelete}>
          <Trash2 size={19} />
        </button>
      </div>
      {ev.archived && <Notice kind="info">Diese Veranstaltung ist archiviert.</Notice>}

      <Section title="Status (Phase)">
        <PhaseStepper value={ev.phase} onChange={(phase) => set({ phase })} />
      </Section>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Section title="Grunddaten">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Datum">
                <input type="date" className="input" value={ev.date} onChange={(e) => set({ date: e.target.value })} />
              </Field>
              <Field label="Enddatum (optional, mehrtägig)">
                <input type="date" className="input" value={ev.endDate ?? ""} min={ev.date} onChange={(e) => set({ endDate: e.target.value || undefined })} />
              </Field>
              <Field label="Beginn">
                <input type="time" className="input" value={ev.start} onChange={(e) => set({ start: e.target.value })} />
              </Field>
              <Field label="Ende">
                <input type="time" className="input" value={ev.end} onChange={(e) => set({ end: e.target.value })} />
              </Field>
              <Field label="Kategorie">
                <select className="input" value={ev.categoryId ?? ""} onChange={(e) => set({ categoryId: e.target.value || undefined })}>
                  <option value="">Keine</option>
                  {cats.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Wiederholung">
                <div className="flex gap-2">
                  <select className="input" value={ev.recurrence.freq} onChange={(e) => set({ recurrence: { ...ev.recurrence, freq: e.target.value as EventItem["recurrence"]["freq"] } })}>
                    <option value="none">Keine</option>
                    <option value="daily">Täglich</option>
                    <option value="weekly">Wöchentlich</option>
                    <option value="monthly">Monatlich</option>
                    <option value="yearly">Jährlich</option>
                  </select>
                  {ev.recurrence.freq !== "none" && (
                    <input type="number" min={1} className="input w-20" title="Intervall" value={ev.recurrence.interval} onChange={(e) => set({ recurrence: { ...ev.recurrence, interval: Math.max(1, +e.target.value) } })} />
                  )}
                </div>
              </Field>
              {ev.recurrence.freq !== "none" && (
                <Field label="Wiederholen bis (optional)" className="sm:col-span-2">
                  <input type="date" className="input" value={ev.recurrence.until ?? ""} onChange={(e) => set({ recurrence: { ...ev.recurrence, until: e.target.value || undefined } })} />
                </Field>
              )}
              <Field label="Beschreibung" className="sm:col-span-2">
                <textarea className="input min-h-28" value={ev.description} onChange={(e) => set({ description: e.target.value })} placeholder="Worum geht es, was ist zu beachten…" />
              </Field>
            </div>
          </Section>

          <Section title="Veranstaltungsort">
            <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
              <input className="input" value={ev.location} onChange={(e) => set({ location: e.target.value })} placeholder="z. B. Aula, Musterstraße 1, Musterstadt" />
              <div className="flex gap-2">
                <input className="input w-40" value={geoQuery} onChange={(e) => setGeoQuery(e.target.value)} placeholder="Adresse suchen" />
                <button className="btn-secondary" onClick={findPlace} disabled={!online || inArtifact()} title={inArtifact() ? "Adresssuche im Artefakt nicht verfügbar" : online ? "" : "Offline nicht verfügbar"}>
                  <Search size={16} />
                </button>
              </div>
            </div>
            <div className="mt-3">
              <EventsMap events={[]} pick={{ lat: ev.lat, lng: ev.lng }} onPick={(lat, lng) => set({ lat, lng })} height={260} />
              <p className="mt-1 flex items-center gap-2 text-xs text-slate-500">
                <MapPin size={12} /> In die Karte tippen, um die Position festzulegen.
                {ev.lat != null && (
                  <button className="text-brand-600" onClick={() => set({ lat: undefined, lng: undefined })}>
                    Position entfernen
                  </button>
                )}
              </p>
            </div>
          </Section>

          <Section title="Personen & Technik">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Verantwortliche Personen" hint="Eingabe mit Enter bestätigen">
                <TagInput value={ev.responsible} onChange={(responsible) => set({ responsible })} placeholder="Name hinzufügen" />
              </Field>
              <Field label="Technische Ausstattung">
                <TagInput value={ev.equipment} onChange={(equipment) => set({ equipment })} placeholder="z. B. 2× Line-Array" />
              </Field>
            </div>
          </Section>

          <Section title="Eigene Zusatzfelder">
            <div className="grid gap-4 sm:grid-cols-2">
              {settings.eventCustomFields.map((f) => (
                <Field key={f.id} label={f.label}>
                  {f.type === "checkbox" ? (
                    <input type="checkbox" className="size-5 accent-brand-600" checked={ev.customFields[f.label] === "ja"} onChange={(e) => set({ customFields: { ...ev.customFields, [f.label]: e.target.checked ? "ja" : "" } })} />
                  ) : f.type === "select" ? (
                    <select className="input" value={ev.customFields[f.label] ?? ""} onChange={(e) => set({ customFields: { ...ev.customFields, [f.label]: e.target.value } })}>
                      <option value="">–</option>
                      {f.options?.map((o) => <option key={o}>{o}</option>)}
                    </select>
                  ) : (
                    <input type={f.type} className="input" value={ev.customFields[f.label] ?? ""} onChange={(e) => set({ customFields: { ...ev.customFields, [f.label]: e.target.value } })} />
                  )}
                </Field>
              ))}
              {Object.entries(ev.customFields)
                .filter(([k]) => !settings.eventCustomFields.some((f) => f.label === k))
                .map(([k, v]) => (
                  <Field key={k} label={k}>
                    <div className="flex gap-2">
                      <input className="input" value={v} onChange={(e) => set({ customFields: { ...ev.customFields, [k]: e.target.value } })} />
                      <button className="icon-btn" onClick={() => { const c = { ...ev.customFields }; delete c[k]; set({ customFields: c }); }} aria-label="Feld entfernen">
                        <X size={16} />
                      </button>
                    </div>
                  </Field>
                ))}
            </div>
            <div className="mt-4 flex gap-2">
              <input className="input" value={newField} onChange={(e) => setNewField(e.target.value)} placeholder="Neues Feld nur für diese Veranstaltung (z. B. Budget)" />
              <button className="btn-secondary" disabled={!newField.trim()} onClick={() => { set({ customFields: { ...ev.customFields, [newField.trim()]: "" } }); setNewField(""); }}>
                <Plus size={16} />
              </button>
            </div>
            <p className="mt-2 text-xs text-slate-500">Felder für alle Veranstaltungen legst du unter Einstellungen → Eigene Felder an.</p>
          </Section>

          <Section
            title="Bilder"
            actions={
              <button className="btn-secondary" onClick={() => uploadTo("imageIds")}>
                <ImagePlus size={16} /> Bilder hinzufügen
              </button>
            }
          >
            {images.length === 0 ? (
              <p className="text-sm text-slate-500">Noch keine Bilder.</p>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {images.map((f) => (
                  <div key={f.id} className="group relative overflow-hidden rounded-xl border border-slate-200 dark:border-white/10">
                    {imgUrls[f.id] && <img src={imgUrls[f.id]} alt={f.name} className="aspect-square w-full object-cover" />}
                    <button className="absolute top-1 right-1 rounded-lg bg-black/50 p-1 text-white opacity-0 group-hover:opacity-100" onClick={() => set({ imageIds: ev.imageIds.filter((x) => x !== f.id) })} aria-label="Bild entfernen">
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Section>

          <Section
            title="Dokumente"
            actions={
              <button className="btn-secondary" onClick={() => uploadTo("documentIds")}>
                <Upload size={16} /> Hochladen
              </button>
            }
          >
            <div className="space-y-2">
              {docs.map((f) => (
                <div key={f.id} className="flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-2 dark:border-white/10">
                  <FileText size={16} className="text-brand-600" />
                  <Link to={`/dateien?datei=${f.id}`} className="flex-1 truncate text-sm font-medium hover:underline">
                    {f.name}
                  </Link>
                  <span className="text-xs text-slate-500">v{f.version}</span>
                  <button className="icon-btn" onClick={() => set({ documentIds: ev.documentIds.filter((x) => x !== f.id) })} aria-label="Verknüpfung lösen">
                    <X size={16} />
                  </button>
                </div>
              ))}
              {docs.length === 0 && <p className="text-sm text-slate-500">Noch keine Dokumente.</p>}
            </div>
            <div className="mt-3 flex gap-2">
              <select className="input" value={linkFile} onChange={(e) => setLinkFile(e.target.value)}>
                <option value="">Vorhandene Datei verknüpfen…</option>
                {files
                  .filter((f) => !ev.documentIds.includes(f.id) && !ev.imageIds.includes(f.id))
                  .map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
              </select>
              <button
                className="btn-secondary"
                disabled={!linkFile}
                onClick={async () => {
                  set({ documentIds: [...ev.documentIds, linkFile] });
                  const f = files.find((x) => x.id === linkFile);
                  if (f && !f.eventIds.includes(ev.id)) await db.files.update(f.id, { eventIds: [...f.eventIds, ev.id] });
                  setLinkFile("");
                }}
              >
                <Link2 size={16} />
              </button>
            </div>
          </Section>
        </div>

        <div className="space-y-4">
          <Section title="Erinnerungen & Fristen" actions={<button className="btn-ghost" onClick={addReminder}><Plus size={16} /> Neu</button>}>
            <div className="space-y-3">
              {ev.reminders.map((r) => (
                <div key={r.id} className={cx("space-y-2 rounded-xl border border-slate-200 p-3 dark:border-white/10", r.done && "opacity-60")}>
                  <div className="flex items-center gap-2">
                    <input type="checkbox" className="size-4 accent-brand-600" checked={r.done} onChange={(e) => set({ reminders: ev.reminders.map((x) => (x.id === r.id ? { ...x, done: e.target.checked } : x)) })} aria-label="Erledigt" />
                    <select className="input py-1" value={r.kind} onChange={(e) => set({ reminders: ev.reminders.map((x) => (x.id === r.id ? { ...x, kind: e.target.value as Reminder["kind"] } : x)) })}>
                      <option value="event">Erinnerung</option>
                      <option value="task">Aufgabe</option>
                      <option value="deadline">Frist</option>
                    </select>
                    <button className="icon-btn" onClick={() => set({ reminders: ev.reminders.filter((x) => x.id !== r.id) })} aria-label="Entfernen">
                      <X size={16} />
                    </button>
                  </div>
                  <input type="datetime-local" className="input" value={r.at.slice(0, 16)} onChange={(e) => set({ reminders: ev.reminders.map((x) => (x.id === r.id ? { ...x, at: e.target.value, notified: false } : x)) })} />
                  <input className="input" placeholder="Text, z. B. Technik testen" value={r.text} onChange={(e) => set({ reminders: ev.reminders.map((x) => (x.id === r.id ? { ...x, text: e.target.value } : x)) })} />
                  {r.notified && <div className="flex items-center gap-1 text-xs text-slate-500"><Bell size={12} /> ausgelöst</div>}
                </div>
              ))}
              {ev.reminders.length === 0 && <p className="text-sm text-slate-500">Keine Erinnerungen. Sie werden angezeigt, solange die App geöffnet ist bzw. als Systembenachrichtigung, falls erlaubt.</p>}
            </div>
          </Section>

          <Section title="Plakate">
            <div className="space-y-2">
              {posters.map((p) => (
                <Link key={p.id} to={`/plakate/${p.id}`} className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm hover:border-brand-400 dark:border-white/10">
                  <PenTool size={15} className="text-brand-600" /> {p.name}
                </Link>
              ))}
            </div>
            <button className="btn-secondary mt-3 w-full" onClick={async () => { const p = await createPoster({ name: `Plakat – ${ev.name}`, eventId: ev.id }); navigate(`/plakate/${p.id}?ki=1`); }}>
              <Plus size={16} /> Plakat für diese Veranstaltung
            </button>
          </Section>

          <Section title="Grundrisse & 3D">
            <div className="space-y-2">
              {plans.map((p) => (
                <Link key={p.id} to={`/grundrisse/${p.id}`} className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm hover:border-brand-400 dark:border-white/10">
                  <Box size={15} className="text-brand-600" /> {p.name}
                </Link>
              ))}
            </div>
            <button className="btn-secondary mt-3 w-full" onClick={async () => { const p = await createFloorplan({ name: `Grundriss – ${ev.name}`, eventId: ev.id }); navigate(`/grundrisse/${p.id}`); }}>
              <Plus size={16} /> Grundriss anlegen
            </button>
          </Section>

          <Section title="Verknüpfte Veranstaltungen">
            <div className="space-y-2">
              {linkedEvents.map((l) => (
                <div key={l.id} className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-white/10">
                  <Link to={`/veranstaltungen/${l.id}`} className="flex-1 truncate font-medium hover:underline">
                    {l.name}
                  </Link>
                  <span className="text-xs text-slate-500">{formatDate(l.date)}</span>
                  <button className="icon-btn size-8" onClick={() => set({ linkedEventIds: ev.linkedEventIds.filter((x) => x !== l.id) })} aria-label="Verknüpfung lösen">
                    <X size={14} />
                  </button>
                </div>
              ))}
            </div>
            <div className="mt-3 flex gap-2">
              <select className="input" value={linkEvent} onChange={(e) => setLinkEvent(e.target.value)}>
                <option value="">Veranstaltung wählen…</option>
                {allEvents
                  .filter((x) => x.id !== ev.id && !ev.linkedEventIds.includes(x.id))
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name} ({formatDate(x.date)})
                    </option>
                  ))}
              </select>
              <button
                className="btn-secondary"
                disabled={!linkEvent}
                onClick={async () => {
                  set({ linkedEventIds: [...ev.linkedEventIds, linkEvent] });
                  const other = await db.events.get(linkEvent);
                  if (other && !other.linkedEventIds.includes(ev.id)) await db.events.update(other.id, { linkedEventIds: [...other.linkedEventIds, ev.id] });
                  setLinkEvent("");
                }}
              >
                <Link2 size={16} />
              </button>
            </div>
          </Section>

          {settings.modules.ai && (
            <Section title="KI-Unterstützung">
              <p className="mb-3 text-sm text-slate-500">Zusammenfassen, Checklisten erstellen, Technik vorschlagen oder Fehler finden – mit allen Daten dieser Veranstaltung als Kontext.</p>
              <Link to={`/assistent?veranstaltung=${ev.id}`} className="btn-primary w-full">
                <Bot size={16} /> KI-Assistent öffnen
              </Link>
            </Section>
          )}

          <p className="px-1 text-xs text-slate-500">
            Erstellt {formatDateTime(ev.createdAt)} · Geändert {formatDateTime(ev.updatedAt)}
          </p>
        </div>
      </div>
    </div>
  );
}

function toLocalInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
