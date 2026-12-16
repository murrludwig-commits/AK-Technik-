import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { can, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createInvitation, revokeInvitation } from "../actions";
import { BenutzerTabs } from "../Tabs";
import { InviteForm } from "./InviteForm";

export const metadata: Metadata = { title: "Einladungen" };

const dtFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" });

/** Offen = weder verwendet, widerrufen noch abgelaufen (Stand: jetzt). */
function isOpen(i: { used_at: string | null; revoked_at: string | null; expires_at: string }): boolean {
  return !i.used_at && !i.revoked_at && new Date(i.expires_at).getTime() > Date.now();
}

export default function InvitationsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Invitations />
    </Suspense>
  );
}

async function Invitations() {
  const user = await requireUser();
  if (!can(user, "users.invite")) return <NoAccess permission="users.invite" />;

  const supabase = await createClient();
  const [{ data: roles }, { data: invites }] = await Promise.all([
    supabase.from("roles").select("id, key, name").order("sort"),
    supabase
      .from("invitations")
      .select("id, email, note, created_at, expires_at, used_at, revoked_at, role:roles(name)")
      .order("created_at", { ascending: false })
      .limit(50),
  ]);
  const invitable = (roles ?? []).filter((r) => r.key !== "owner" && (r.key !== "admin" || user.isOwner));

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>Verwaltung</p>
          <h1 className="page-title">Einladungen</h1>
        </div>
      </header>
      <BenutzerTabs user={user} current="einladungen" />

      <p className="notice notice--info" style={{ margin: 0 }}>
        Personen ohne Link einladen? Unter <Link href="/freischaltungen">Freischaltungen</Link> hinterlegst du E-Mail, Name, Rolle und Lehrer/Schüler.
      </p>

      <section className="card" aria-labelledby="h-neu">
        <h2 id="h-neu" className="card__title">Neue Einladung</h2>
        <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
          Jede Einladung gilt für genau ein Konto. Wer sich damit registriert, ist sofort mit der gewählten Rolle aktiv.
        </p>
        <InviteForm action={createInvitation} roles={invitable.map(({ id, name }) => ({ id, name }))} />
      </section>

      <section className="card" aria-labelledby="h-liste">
        <h2 id="h-liste" className="card__title">Bisherige Einladungen</h2>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col" style={{ width: "28%" }}>Notiz / E-Mail</th>
                <th scope="col" style={{ width: "18%" }}>Rolle</th>
                <th scope="col" style={{ width: "20%" }}>Erstellt</th>
                <th scope="col" style={{ width: "20%" }}>Status</th>
                <th scope="col" style={{ width: "14%" }}><span className="sr-only">Aktion</span></th>
              </tr>
            </thead>
            <tbody>
              {(invites ?? []).length === 0 && (
                <tr><td colSpan={5} className="muted">Noch keine Einladungen.</td></tr>
              )}
              {(invites ?? []).map((i) => {
                const role = (i.role as unknown as { name: string } | null)?.name ?? "–";
                const open = isOpen(i);
                const state = i.used_at ? ["Verwendet", "chip--ok"] : i.revoked_at ? ["Widerrufen", "chip--error"] : open ? [`Offen bis ${dtFmt.format(new Date(i.expires_at))}`, "chip--info"] : ["Abgelaufen", "chip--warn"];
                return (
                  <tr key={i.id}>
                    <th scope="row">{i.note ?? i.email ?? <span className="muted">–</span>}</th>
                    <td>{role}</td>
                    <td className="muted">{dtFmt.format(new Date(i.created_at))}</td>
                    <td><span className={`chip ${state[1]}`}>{state[0]}</span></td>
                    <td>
                      {open && (
                        <ActionForm action={revokeInvitation} submitLabel="Widerrufen" pendingLabel="…" variant="danger">
                          <input type="hidden" name="invitation_id" value={i.id} />
                        </ActionForm>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
