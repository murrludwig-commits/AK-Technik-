import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { Field, SelectField } from "@/components/form/Field";
import { can, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { TASK_DONE } from "@/lib/tasks";
import { deleteTeam, saveTeam, setTeamMember } from "../actions";
import { openChatFor } from "@/app/chat/actions";

export const metadata: Metadata = { title: "Teams" };

export default function TeamsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Teams />
    </Suspense>
  );
}

async function Teams() {
  const user = await requireUser();
  if (!can(user, "tasks.view") && !can(user, "tasks.manage")) return <NoAccess permission="tasks.view" />;
  const manager = can(user, "tasks.manage");
  const supabase = await createClient();
  const [{ data: teams }, { data: members }, { data: tasks }] = await Promise.all([
    supabase.from("teams").select("id, name, description, team_members(user_id, is_lead)").order("name"),
    supabase.rpc("active_members"),
    supabase.from("tasks").select("team_id").not("team_id", "is", null).not("status", "in", `(${TASK_DONE.join(",")})`),
  ]);
  const all = (members ?? []) as { id: string; name: string }[];
  const names = new Map(all.map((m) => [m.id, m.name]));
  const openCount = (teamId: string) => (tasks ?? []).filter((t) => t.team_id === teamId).length;

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/aufgaben">Aufgaben</Link></p>
          <h1 className="page-title">Teams</h1>
        </div>
      </header>

      {(teams ?? []).length === 0 && <p className="muted">Noch keine Teams angelegt.</p>}
      <div className="grid">
        {(teams ?? []).map((team) => {
          const tm = (team.team_members ?? []) as { user_id: string; is_lead: boolean }[];
          const inTeam = new Set(tm.map((m) => m.user_id));
          return (
            <section key={team.id} className="card" aria-label={team.name}>
              <h2 className="card__title">{team.name}</h2>
              {team.description && <p className="muted">{team.description}</p>}
              <p><Link href={`/aufgaben?ansicht=liste&filter=alle&team=${team.id}`}>{openCount(team.id)} offene Aufgaben</Link></p>
              {can(user, "chat.use") && (manager || inTeam.has(user.id)) && (
                <ActionForm action={openChatFor} submitLabel="Teamchat öffnen" pendingLabel="…" variant="secondary">
                  <input type="hidden" name="kind" value="team" />
                  <input type="hidden" name="ref" value={team.id} />
                </ActionForm>
              )}
              <ul className="list">
                {tm.length === 0 && <li className="list__row muted">Keine Mitglieder.</li>}
                {tm.map((m) => (
                  <li key={m.user_id} className="list__row">
                    <span>{names.get(m.user_id) ?? "Mitglied"}{m.is_lead && <span className="chip chip--info" style={{ marginLeft: 6 }}>Leitung</span>}</span>
                    {manager && (
                      <ActionForm action={setTeamMember} submitLabel="Entfernen" pendingLabel="…" variant="danger" className="form">
                        <input type="hidden" name="team_id" value={team.id} />
                        <input type="hidden" name="user_id" value={m.user_id} />
                        <input type="hidden" name="remove" value="1" />
                      </ActionForm>
                    )}
                  </li>
                ))}
              </ul>
              {manager && (
                <>
                  <ActionForm action={setTeamMember} submitLabel="Hinzufügen" variant="secondary">
                    <input type="hidden" name="team_id" value={team.id} />
                    <SelectField label="Mitglied" name="user_id" required defaultValue="">
                      <option value="" disabled>– Person wählen –</option>
                      {all.filter((m) => !inTeam.has(m.id)).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                    </SelectField>
                    <label className="check"><input type="checkbox" name="is_lead" /> Teamleitung</label>
                  </ActionForm>
                  <ActionForm action={deleteTeam} submitLabel="Team löschen" variant="danger">
                    <input type="hidden" name="team_id" value={team.id} />
                  </ActionForm>
                </>
              )}
            </section>
          );
        })}
      </div>

      {manager && (
        <section className="card" aria-labelledby="h-new">
          <h2 id="h-new" className="card__title">Neues Team</h2>
          <ActionForm action={saveTeam} submitLabel="Team anlegen">
            <Field label="Name" name="name" required minLength={2} maxLength={60} />
            <Field label="Beschreibung (optional)" name="description" maxLength={300} />
          </ActionForm>
        </section>
      )}
    </>
  );
}
