import type { Metadata } from "next";
import Link from "next/link";
import { CustomFields, CustomStatusForm } from "@/components/custom/CustomFields";
import { FileAttachments } from "@/components/files/FileAttachments";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { Field, SelectField } from "@/components/form/Field";
import { PriorityChip } from "@/components/orders/Badges";
import { can, requireUser } from "@/lib/auth";
import { TONE_CLASS } from "@/lib/orders";
import { createClient } from "@/lib/supabase/server";
import { RECURRENCE, TASK_DONE, TASK_STATUS, formatMinutes, isOverdue, taskStatusLabel, taskStatusText, taskStatusTone } from "@/lib/tasks";
import { berlinDay } from "@/lib/time";
import {
  addChecklist, addComment, approveTask, handover, logTime, removeChecklist,
  setProgress, setTaskStatus, toggleChecklist, volunteer,
} from "../actions";

export const metadata: Metadata = { title: "Aufgabe" };

type Search = Promise<{ ok?: string }>;
const NOTICES: Record<string, string> = {
  angelegt: "Aufgabe angelegt.",
  gespeichert: "Änderungen gespeichert.",
  status: "Status geändert.",
  abgenommen: "Aufgabe abgenommen.",
  uebernommen: "Du hast die Aufgabe übernommen.",
  uebergeben: "Aufgabe übergeben.",
  vertretung: "Vertretung eingetragen.",
};
const dt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" });
const dOnly = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "Europe/Berlin" });

const HISTORY: Record<string, (d: Record<string, unknown>) => string> = {
  created: () => "Aufgabe angelegt",
  updated: () => "Angaben geändert",
  assigned: () => "Zuweisung geändert",
  status: (d) => `Status: ${taskStatusLabel(String(d.von ?? ""))} → ${taskStatusLabel(String(d.nach ?? ""))}`,
  custom_fields: () => "Zusatzfelder geändert",
  custom_status: (d) => (d.status ? `Eigener Status: ${String(d.status)}` : "Eigener Status entfernt"),
  approved: () => "Erledigung abgenommen",
  progress: (d) => `Fortschritt auf ${String(d.fortschritt ?? "?")} %`,
  volunteered: () => "Freiwillig übernommen",
  checklist_added: (d) => `Checklistenpunkt „${String(d.punkt ?? "")}“ hinzugefügt`,
  checklist_removed: (d) => `Checklistenpunkt „${String(d.punkt ?? "")}“ entfernt`,
  comment: () => "Kommentar geschrieben",
  time: (d) => `${formatMinutes(Number(d.minuten ?? 0))} erfasst`,
  handover: () => "Aufgabe übergeben",
  substitute: () => "Vertretung eingetragen",
};

export default function TaskPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Task params={params} searchParams={searchParams} />
    </Suspense>
  );
}

function nowMs(): number {
  return Date.now();
}

async function Task({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  const user = await requireUser();
  if (!can(user, "tasks.view") && !can(user, "tasks.manage")) return <NoAccess permission="tasks.view" />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const notice = NOTICES[(await searchParams).ok ?? ""];
  const supabase = await createClient();
  const [{ data: t }, { data: assignees }, { data: checklist }, { data: comments }, { data: times }, { data: history }, { data: members }] = await Promise.all([
    supabase.from("tasks").select("*, task_types(name), teams(name), orders(id, title, order_number)").eq("id", id).maybeSingle(),
    supabase.from("task_assignees").select("user_id, volunteer, substitute_for").eq("task_id", id),
    supabase.from("task_checklist").select("id, text, done").eq("task_id", id).order("sort").order("id"),
    supabase.from("task_comments").select("id, user_id, body, created_at").eq("task_id", id).order("created_at"),
    supabase.from("task_time").select("id, user_id, minutes, note, worked_on").eq("task_id", id).order("worked_on", { ascending: false }),
    supabase.from("task_history").select("id, occurred_at, actor_id, kind, data").eq("task_id", id).order("occurred_at", { ascending: false }).limit(50),
    supabase.rpc("active_members"),
  ]);
  if (!t) notFound();

  const names = new Map(((members ?? []) as { id: string; name: string }[]).map((m) => [m.id, m.name]));
  const name = (uid: string | null) => (uid ? names.get(uid) ?? "Mitglied" : "System");
  const list = assignees ?? [];
  const isAssignee = list.some((a) => a.user_id === user.id);
  const isResponsible = t.responsible_id === user.id;
  const manager = can(user, "tasks.manage");
  const canWork = manager || isAssignee || isResponsible;
  const canApprove = (manager || isResponsible) && t.status === "erledigt" && t.needs_approval && !t.approved_at;
  const done = TASK_DONE.includes(t.status);
  const full = t.max_volunteers !== null && list.length >= t.max_volunteers;
  const canVolunteer = t.open_for_volunteers && !done && !isAssignee && !full;
  const overdue = isOverdue(t, nowMs());
  const totalMinutes = (times ?? []).reduce((s, r) => s + r.minutes, 0);
  const type = (t.task_types as { name: string } | null)?.name;
  const team = (t.teams as { name: string } | null)?.name;
  const order = t.orders as { id: string; title: string; order_number: string } | null;
  const rec = RECURRENCE.find((r) => r.key === t.recurrence);

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/aufgaben">Aufgaben</Link> / {t.task_number}</p>
          <h1 className="page-title">{t.title}</h1>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
            <span className={`chip ${TONE_CLASS[taskStatusTone(t.status)]}`}>{taskStatusText(t.status, t.custom_status_id)}</span>
            <PriorityChip priority={t.priority} />
            {overdue && <span className="chip chip--error">Überfällig</span>}
            {t.needs_approval && (t.approved_at ? <span className="chip chip--ok">Abgenommen</span> : <span className="chip chip--neutral">Abnahme nötig</span>)}
          </div>
        </div>
        {manager && <Link className="btn" href={`/aufgaben/${t.id}/bearbeiten`}>Bearbeiten</Link>}
      </header>
      {notice && <p role="status" className="notice notice--ok">{notice}</p>}

      <div className="grid">
        <section className="card" aria-labelledby="h-info">
          <h2 id="h-info" className="card__title">Angaben</h2>
          {t.description && <p style={{ whiteSpace: "pre-wrap" }}>{t.description}</p>}
          <dl className="dl">
            <dt>Frist</dt><dd>{t.due_at ? dt.format(new Date(t.due_at)) : "keine"}</dd>
            <dt>Typ</dt><dd>{type ?? "–"}</dd>
            <dt>Verantwortlich</dt><dd>{t.responsible_id ? name(t.responsible_id) : "–"}</dd>
            <dt>Team</dt><dd>{team ?? "–"}</dd>
            <dt>Auftrag</dt><dd>{order ? <Link href={`/auftraege/${order.id}`}>{order.order_number} · {order.title}</Link> : "–"}</dd>
            <dt>Wiederholung</dt><dd>{rec?.label ?? "Einmalig"}</dd>
            <dt>Zeit gesamt</dt><dd>{totalMinutes ? formatMinutes(totalMinutes) : "–"}</dd>
          </dl>
        </section>

        <section className="card" aria-labelledby="h-team">
          <h2 id="h-team" className="card__title">Zugewiesen{t.max_volunteers ? ` (${list.length}/${t.max_volunteers})` : ""}</h2>
          {list.length === 0 ? <p className="muted">Noch niemand.</p> : (
            <ul className="list">
              {list.map((a) => (
                <li key={a.user_id} className="list__row" style={{ justifyContent: "flex-start", flexWrap: "wrap" }}>
                  {name(a.user_id)}
                  {a.volunteer && <span className="chip chip--info" style={{ marginLeft: 6 }}>freiwillig</span>}
                  {a.substitute_for && <span className="muted"> – vertritt {name(a.substitute_for)}</span>}
                </li>
              ))}
            </ul>
          )}
          {canVolunteer && (
            <ActionForm action={volunteer} submitLabel="Ich übernehme das">
              <input type="hidden" name="task_id" value={t.id} />
            </ActionForm>
          )}
          {canWork && !done && (members ?? []).length > 0 && (
            <ActionForm action={handover} submitLabel="Übergeben" variant="secondary">
              <input type="hidden" name="task_id" value={t.id} />
              <div className="form__row">
                <SelectField label="An" name="to" required defaultValue="">
                  <option value="" disabled>– Person wählen –</option>
                  {((members ?? []) as { id: string; name: string }[]).filter((m) => m.id !== user.id).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </SelectField>
                <SelectField label="Art" name="mode" defaultValue="uebergabe">
                  <option value="uebergabe">Übergabe (ich gebe ab)</option>
                  <option value="vertretung">Vertretung (ich bleibe zugewiesen)</option>
                </SelectField>
              </div>
            </ActionForm>
          )}
        </section>
      </div>

      <CustomFields entity="task" id={t.id} values={t.custom} canEdit={canWork} />

      {canWork && (
        <section className="card" aria-labelledby="h-status">
          <h2 id="h-status" className="card__title">Status und Fortschritt</h2>
          <div className="progress" aria-label={`Fortschritt ${t.progress} %`}><div style={{ width: `${t.progress}%` }} /></div>
          <p className="muted" style={{ marginTop: 4 }}>{t.progress} % erledigt</p>
          <div className="form__row">
            <ActionForm action={setTaskStatus} submitLabel="Status setzen" variant="secondary" className="form form--inline">
              <input type="hidden" name="task_id" value={t.id} />
              <SelectField label="Status" name="status" defaultValue={t.status}>
                {TASK_STATUS.map((s) => <option key={s.key} value={s.key}>{taskStatusLabel(s.key)}</option>)}
              </SelectField>
            </ActionForm>
            <CustomStatusForm entity="task" id={t.id} current={t.custom_status_id ?? null} canEdit={canWork} />
            <ActionForm action={setProgress} submitLabel="Fortschritt speichern" variant="secondary" className="form form--inline">
              <input type="hidden" name="task_id" value={t.id} />
              <Field label="Fortschritt in %" name="progress" type="number" min={0} max={100} step={5} defaultValue={String(t.progress)} />
            </ActionForm>
          </div>
          {canApprove && (
            <ActionForm action={approveTask} submitLabel="Erledigung abnehmen">
              <input type="hidden" name="task_id" value={t.id} />
              <p className="muted" style={{ margin: 0 }}>Die Aufgabe wurde als erledigt gemeldet und wartet auf deine Abnahme.</p>
            </ActionForm>
          )}
        </section>
      )}

      <div className="grid">
        <section className="card" aria-labelledby="h-check">
          <h2 id="h-check" className="card__title">Checkliste</h2>
          {(checklist ?? []).length === 0 && <p className="muted">Keine Punkte.</p>}
          <ul className="list">
            {(checklist ?? []).map((c) => (
              <li key={c.id} className="list__row" style={{ flexWrap: "wrap" }}>
                <span style={{ flex: 1, textDecoration: c.done ? "line-through" : undefined }}>{c.done ? "✓ " : ""}{c.text}</span>
                {canWork && (
                  <>
                    <ActionForm action={toggleChecklist} submitLabel={c.done ? "Wieder öffnen" : "Erledigt"} pendingLabel="…" variant={c.done ? "secondary" : "primary"} className="form">
                      <input type="hidden" name="task_id" value={t.id} />
                      <input type="hidden" name="item_id" value={c.id} />
                      <input type="hidden" name="done" value={c.done ? "0" : "1"} />
                    </ActionForm>
                    <ActionForm action={removeChecklist} submitLabel="Löschen" pendingLabel="…" variant="danger" className="form">
                      <input type="hidden" name="task_id" value={t.id} />
                      <input type="hidden" name="item_id" value={c.id} />
                    </ActionForm>
                  </>
                )}
              </li>
            ))}
          </ul>
          {canWork && (
            <ActionForm action={addChecklist} submitLabel="Punkt hinzufügen" variant="secondary">
              <input type="hidden" name="task_id" value={t.id} />
              <Field label="Neuer Punkt" name="text" required maxLength={200} />
            </ActionForm>
          )}
        </section>

        <section className="card" aria-labelledby="h-time">
          <h2 id="h-time" className="card__title">Zeiterfassung</h2>
          {(times ?? []).length === 0 ? <p className="muted">Noch keine Zeit erfasst.</p> : (
            <ul className="list">
              {(times ?? []).map((r) => (
                <li key={r.id} className="list__row" style={{ justifyContent: "flex-start", flexWrap: "wrap" }}>{dOnly.format(new Date(`${r.worked_on}T12:00:00Z`))}: <strong>{formatMinutes(r.minutes)}</strong> – {name(r.user_id)}{r.note ? ` (${r.note})` : ""}</li>
              ))}
            </ul>
          )}
          {canWork && (
            <ActionForm action={logTime} submitLabel="Zeit erfassen" variant="secondary">
              <input type="hidden" name="task_id" value={t.id} />
              <div className="form__row">
                <Field label="Stunden" name="hours" type="number" min={0} max={24} step={0.5} defaultValue="0" />
                <Field label="Minuten" name="minutes" type="number" min={0} max={59} defaultValue="30" />
                <Field label="Tag" name="day" type="date" defaultValue={berlinDay(new Date(nowMs()))} />
              </div>
              <Field label="Notiz (optional)" name="note" maxLength={200} />
            </ActionForm>
          )}
        </section>
      </div>

      <section className="card" aria-labelledby="h-comments">
        <h2 id="h-comments" className="card__title">Kommentare</h2>
        {(comments ?? []).length === 0 && <p className="muted">Noch keine Kommentare.</p>}
        <ul className="list">
          {(comments ?? []).map((c) => (
            <li key={c.id} className="list__row" style={{ display: "block" }}>
              <strong>{name(c.user_id)}</strong> <span className="muted" style={{ fontSize: 12 }}>{dt.format(new Date(c.created_at))}</span>
              <p style={{ margin: "2px 0 0", whiteSpace: "pre-wrap" }}>{c.body}</p>
            </li>
          ))}
        </ul>
        <ActionForm action={addComment} submitLabel="Kommentieren" variant="secondary">
          <input type="hidden" name="task_id" value={t.id} />
          <div className="field">
            <label htmlFor="body">Kommentar</label>
            <textarea id="body" name="body" rows={2} maxLength={2000} required />
          </div>
        </ActionForm>
      </section>

      <Suspense fallback={null}>
        <FileAttachments kind="task" id={t.id} user={user} />
      </Suspense>

      <section className="card" aria-labelledby="h-hist">
        <h2 id="h-hist" className="card__title">Verlauf</h2>
        <ul className="list">
          {(history ?? []).map((h) => (
            <li key={h.id} className="list__row" style={{ justifyContent: "flex-start", flexWrap: "wrap" }}>
              <span className="muted" style={{ fontSize: 12 }}>{dt.format(new Date(h.occurred_at))}</span> · {(HISTORY[h.kind] ?? (() => h.kind))((h.data ?? {}) as Record<string, unknown>)} – {name(h.actor_id)}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
