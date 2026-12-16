import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { can, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createPreRegistration, revokePreRegistration } from "@/app/benutzer/actions";
import { PreRegistrationForm } from "./PreRegistrationForm";

export const metadata: Metadata = { title: "Freischaltungen" };

export default function PreRegistrationsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PreRegistrations />
    </Suspense>
  );
}

async function PreRegistrations() {
  const user = await requireUser();
  if (!can(user, "users.invite")) return <NoAccess permission="users.invite" />;

  const supabase = await createClient();
  const [{ data: roles }, { data: preRegs }] = await Promise.all([
    supabase.from("roles").select("id, key, name").order("sort"),
    supabase
      .from("pre_registrations")
      .select("id, email, first_name, last_name, person_type, class_label, class_level, created_at, used_at, revoked_at, role:roles(name)")
      .order("created_at", { ascending: false })
      .limit(200),
  ]);
  const invitable = (roles ?? []).filter((r) => r.key !== "owner" && (r.key !== "admin" || user.isOwner));
  const open = (preRegs ?? []).filter((r) => !r.used_at && !r.revoked_at).length;

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>Verwaltung</p>
          <h1 className="page-title">Freischaltungen</h1>
          <p className="muted" style={{ margin: 0 }}>{open === 1 ? "1 Person wartet auf Aktivierung" : `${open} Personen warten auf Aktivierung`}</p>
        </div>
        <Link href="/benutzer/einladungen" className="btn">Einladungslinks</Link>
      </header>

      <section className="card" aria-labelledby="h-vorab">
        <h2 id="h-vorab" className="card__title">Neue E-Mail freischalten</h2>
        <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
          Ohne Passwort und ohne Link: Du hinterlegst E-Mail, Name, Rolle und ob es ein Lehrer oder Schüler ist.
          Die Person tippt in der App auf „Konto aktivieren“, gibt ihre E-Mail ein, sucht sich ein Passwort aus
          und ist sofort mit dieser Rolle drin.
        </p>
        <p className="notice notice--info" style={{ margin: 0 }}>
          Tipp: Es wird keine E-Mail verschickt. Gib der Person selbst Bescheid und schalte ihre E-Mail erst kurz vorher frei –
          wer eine freigeschaltete E-Mail kennt, kann damit ein Passwort festlegen. Nicht benutzte Freischaltungen kannst du jederzeit widerrufen.
        </p>
        <PreRegistrationForm action={createPreRegistration} roles={invitable.map(({ id, name }) => ({ id, name }))} />
      </section>

      <section className="card" aria-labelledby="h-liste">
        <h2 id="h-liste" className="card__title">Freigeschaltete E-Mails</h2>
        {(preRegs ?? []).length === 0 && <p className="muted" style={{ margin: 0 }}>Noch keine freigeschalteten E-Mails.</p>}
        <ul className="prereg-list">
          {(preRegs ?? []).map((r) => {
            const role = (r.role as unknown as { name: string } | null)?.name ?? "–";
            const open = !r.used_at && !r.revoked_at;
            const state = r.used_at ? ["Aktiviert", "chip--ok"] : r.revoked_at ? ["Widerrufen", "chip--error"] : ["Wartet auf Aktivierung", "chip--info"];
            const kind = r.person_type === "lehrer" ? "Lehrer/in" : `Schüler/in${r.class_label ? ` (${r.class_label})` : r.class_level ? ` (Stufe ${r.class_level})` : ""}`;
            return (
              <li key={r.id} className="prereg-item" aria-label={`${r.first_name} ${r.last_name}`}>
                <div className="prereg-item__main">
                  <strong>{r.first_name} {r.last_name}</strong>
                  <span className="muted prereg-item__mail">{r.email}</span>
                  <span className="muted">{role} · {kind}</span>
                </div>
                <div className="prereg-item__side">
                  <span className={`chip ${state[1]}`}>{state[0]}</span>
                  {open && (
                    <ActionForm action={revokePreRegistration} submitLabel="Widerrufen" pendingLabel="…" variant="danger">
                      <input type="hidden" name="pre_registration_id" value={r.id} />
                    </ActionForm>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}
