import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { PriorityChip } from "@/components/orders/Badges";
import { can, requireUser } from "@/lib/auth";
import { TONE_CLASS } from "@/lib/orders";
import { createClient } from "@/lib/supabase/server";
import { KANBAN_COLUMNS, TASK_DONE, columnFor, isOverdue, taskStatusText, taskStatusTone } from "@/lib/tasks";
import { volunteer } from "./actions";

export const metadata: Metadata = { title: "Aufgaben" };

type Search = Promise<{ ansicht?: string; filter?: string; q?: string; team?: string }>;
const dFmt = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

const FILTERS = [
  ["meine", "Meine"],
  ["freiwillig", "Offen für Freiwillige"],
  ["ueberfaellig", "Überfällig"],
  ["alle", "Alle offenen"],
  ["erledigt", "Erledigt"],
] as const;

export default function TasksPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Tasks searchParams={searchParams} />
    </Suspense>
  );
}

/** Jetzt in Millisekunden – als Funktion, damit es beim Abruf bestimmt wird. */
function nowMs(): number {
  return Date.now();
}

interface Row {
  id: string; task_number: string; title: string; status: string; custom_status_id: string | null; priority: string; due_at: string | null; progress: number;
  open_for_volunteers: boolean; max_volunteers: number | null; needs_approval: boolean; approved_at: string | null;
  responsible_id: string | null; team_id: string | null; order_id: string | null;
  task_assignees: { user_id: string }[];
}

async function Tasks({ searchParams }: { searchParams: Search }) {
  const user = await requireUser();
  if (!can(user, "tasks.view") && !can(user, "tasks.manage")) return <NoAccess permission="tasks.view" />;
  const { ansicht = "kanban", filter = "meine", q = "", team = "" } = await searchParams;
  const supabase = await createClient();

  let query = supabase.from("tasks")
    .select("id, task_number, title, status, custom_status_id, priority, due_at, progress, open_for_volunteers, max_volunteers, needs_approval, approved_at, responsible_id, team_id, order_id, task_assignees(user_id)")
    .order("due_at", { ascending: true, nullsFirst: false }).limit(400);
  query = filter === "erledigt" ? query.in("status", [...TASK_DONE]) : query.not("status", "in", `(${TASK_DONE.join(",")})`);
  const term = q.replace(/[,()*%\\]/g, " ").trim().slice(0, 60);
  if (/^[0-9a-f-]{36}$/.test(team)) query = query.eq("team_id", team);
  if (term) query = query.or(`title.ilike.*${term}*,task_number.ilike.*${term}*`);
  const [{ data, error }, { data: myTeams }, { data: members }] = await Promise.all([
    query,
    supabase.from("team_members").select("team_id").eq("user_id", user.id),
    supabase.rpc("active_members"),
  ]);
  const teamIds = new Set((myTeams ?? []).map((t) => t.team_id));
  const now = nowMs();
  const mine = (t: Row) => t.task_assignees.some((a) => a.user_id === user.id) || t.responsible_id === user.id || (t.team_id !== null && teamIds.has(t.team_id));
  let tasks = (data ?? []) as Row[];
  if (filter === "meine") tasks = tasks.filter(mine);
  if (filter === "freiwillig") tasks = tasks.filter((t) => t.open_for_volunteers && !t.task_assignees.some((a) => a.user_id === user.id) && (t.max_volunteers === null || t.task_assignees.length < t.max_volunteers));
  if (filter === "ueberfaellig") tasks = tasks.filter((t) => isOverdue(t, now));
  const names = new Map(((members ?? []) as { id: string; name: string }[]).map((m) => [m.id, m.name]));
  const overdueCount = ((data ?? []) as Row[]).filter((t) => isOverdue(t, now) && mine(t)).length;
  const link = (o: Record<string, string>) => `/aufgaben?${new URLSearchParams({ ansicht, filter, ...(q ? { q } : {}), ...(team ? { team } : {}), ...o })}`;

  const Card = ({ t }: { t: Row }) => {
    const overdue = isOverdue(t, now);
    const canVolunteer = t.open_for_volunteers && !TASK_DONE.includes(t.status) && !t.task_assignees.some((a) => a.user_id === user.id) && (t.max_volunteers === null || t.task_assignees.length < t.max_volunteers);
    return (
      <article className={`task-card${overdue ? " is-overdue" : ""}`}>
        <Link href={`/aufgaben/${t.id}`} className="task-card__title">{t.title}</Link>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          {(t.priority === "hoch" || t.priority === "dringend") && <PriorityChip priority={t.priority} />}
          {overdue && <span className="chip chip--error">Überfällig</span>}
          {t.status === "erledigt" && t.needs_approval && !t.approved_at && <span className="chip chip--warn">Wartet auf Abnahme</span>}
          {t.open_for_volunteers && <span className="chip chip--info">Freiwillige</span>}
        </div>
        {t.due_at && <span className="muted" style={{ fontSize: 12 }}>Frist: {dFmt.format(new Date(t.due_at))}</span>}
        {t.progress > 0 && t.status !== "erledigt" && <div className="progress" aria-label={`Fortschritt ${t.progress} %`}><div style={{ width: `${t.progress}%` }} /></div>}
        <span className="muted" style={{ fontSize: 12 }}>
          {t.task_assignees.length ? t.task_assignees.map((a) => names.get(a.user_id) ?? "Mitglied").join(", ") : "noch niemand"}
        </span>
        {canVolunteer && (
          <ActionForm action={volunteer} submitLabel="Übernehmen" pendingLabel="…" variant="secondary" className="form">
            <input type="hidden" name="task_id" value={t.id} />
          </ActionForm>
        )}
      </article>
    );
  };

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>Aufgaben und Teamorganisation</p>
          <h1 className="page-title">Aufgaben</h1>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Link className="btn" href="/aufgaben/teams">Teams</Link>
          <a className="btn" href={`/aufgaben/export?filter=${filter}`}>Export (CSV)</a>
          {can(user, "tasks.manage") && <Link href="/aufgaben/neu" className="btn btn--primary">+ Neue Aufgabe</Link>}
        </div>
      </header>
      {overdueCount > 0 && filter !== "ueberfaellig" && (
        <p className="notice notice--error">Du hast {overdueCount} überfällige {overdueCount === 1 ? "Aufgabe" : "Aufgaben"}. <Link href={link({ filter: "ueberfaellig" })}>Anzeigen</Link></p>
      )}

      <div className="toolbar" style={{ justifyContent: "space-between" }}>
        <nav aria-label="Filter" className="tabs">
          {FILTERS.map(([k, l]) => <Link key={k} href={link({ filter: k })} aria-current={filter === k ? "page" : undefined}>{l}</Link>)}
        </nav>
        <nav aria-label="Ansicht" className="tabs">
          <Link href={link({ ansicht: "kanban" })} aria-current={ansicht === "kanban" ? "page" : undefined}>Kanban</Link>
          <Link href={link({ ansicht: "liste" })} aria-current={ansicht === "liste" ? "page" : undefined}>Liste</Link>
        </nav>
      </div>
      <form className="toolbar" role="search" aria-label="Aufgaben suchen">
        <input type="hidden" name="ansicht" value={ansicht} />
        <input type="hidden" name="filter" value={filter} />
        <div className="field" style={{ flex: "1 1 240px" }}>
          <label htmlFor="q">Suche</label>
          <input id="q" name="q" type="search" defaultValue={q} placeholder="Titel oder Nummer" />
        </div>
        <button type="submit" className="btn">Suchen</button>
      </form>

      {error && <p className="notice notice--error">Aufgaben konnten nicht geladen werden: {error.message}</p>}
      {tasks.length === 0 && <p className="muted">Keine Aufgaben in dieser Ansicht.</p>}

      {ansicht === "kanban" && tasks.length > 0 && (
        <div className="kanban">
          {KANBAN_COLUMNS.filter((c) => filter === "erledigt" ? c.key === "erledigt" : c.key !== "erledigt" || tasks.some((t) => t.status === "erledigt")).map((c) => {
            const list = tasks.filter((t) => columnFor(t.status) === c.key);
            return (
              <section key={c.key} className="kanban__col" aria-label={c.label}>
                <h2 className="kanban__head">{c.label} <span className="muted">{list.length}</span></h2>
                {list.map((t) => <Card key={t.id} t={t} />)}
              </section>
            );
          })}
        </div>
      )}

      {ansicht === "liste" && tasks.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th scope="col" style={{ width: "34%" }}>Aufgabe</th><th scope="col" style={{ width: "18%" }}>Frist</th><th scope="col" style={{ width: "22%" }}>Zugewiesen</th><th scope="col" style={{ width: "12%" }}>Fortschritt</th><th scope="col" style={{ width: "14%" }}>Status</th></tr></thead>
            <tbody>
              {tasks.map((t) => (
                <tr key={t.id}>
                  <th scope="row"><Link href={`/aufgaben/${t.id}`}>{t.title}</Link><div className="muted" style={{ fontSize: 12, fontWeight: 400 }}>{t.task_number}</div></th>
                  <td style={isOverdue(t, now) ? { color: "var(--error-fg)", fontWeight: 600 } : undefined}>{t.due_at ? dFmt.format(new Date(t.due_at)) : "–"}</td>
                  <td>{t.task_assignees.map((a) => names.get(a.user_id) ?? "Mitglied").join(", ") || "–"}</td>
                  <td>{t.progress} %</td>
                  <td><span className={`chip ${TONE_CLASS[taskStatusTone(t.status)]}`}>{taskStatusText(t.status, t.custom_status_id)}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
