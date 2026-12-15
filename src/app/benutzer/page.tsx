import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { StatusBadge } from "@/components/StatusBadge";
import { can, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { STATUS_LABEL, fullName, type MemberStatus, type Profile, type Role } from "@/lib/types";
import { BenutzerTabs } from "./Tabs";

export const metadata: Metadata = { title: "Benutzer" };

type Search = Promise<{ q?: string; status?: string; rolle?: string }>;

export default function UsersPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Users searchParams={searchParams} />
    </Suspense>
  );
}

async function Users({ searchParams }: { searchParams: Search }) {
  const user = await requireUser();
  if (!can(user, "users.view")) return <NoAccess permission="users.view" />;

  const { q = "", status = "", rolle = "" } = await searchParams;
  const supabase = await createClient();

  let query = supabase
    .from("profiles")
    .select("id, first_name, last_name, email, status, class_label, class_level, graduation_year, member_number, is_owner, role:roles(id, name, key)")
    .order("last_name")
    .order("first_name");
  const term = q.replace(/[,()*%\\]/g, " ").trim().slice(0, 60);
  if (term) query = query.or(`first_name.ilike.*${term}*,last_name.ilike.*${term}*,email.ilike.*${term}*,member_number.ilike.*${term}*`);
  if (status in STATUS_LABEL) query = query.eq("status", status);
  if (/^[0-9a-f-]{36}$/.test(rolle)) query = query.eq("role_id", rolle);

  const [{ data: rows, error }, { data: roles }, { count: pendingCount }] = await Promise.all([
    query,
    supabase.from("roles").select("id, name").order("sort"),
    supabase.from("profiles").select("id", { count: "exact", head: true }).eq("status", "pending"),
  ]);
  const people = (rows ?? []) as unknown as (Profile & { role: Pick<Role, "id" | "name" | "key"> | null })[];

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>
            Verwaltung
          </p>
          <h1 className="page-title">Benutzer</h1>
        </div>
        {can(user, "users.invite") && (
          <Link href="/benutzer/einladungen" className="btn btn--primary">
            Benutzer einladen
          </Link>
        )}
      </header>
      <BenutzerTabs user={user} current="liste" />

      {!!pendingCount && (
        <p className="notice notice--info">
          {pendingCount === 1 ? "1 Konto wartet" : `${pendingCount} Konten warten`} auf Freigabe.{" "}
          <Link href="/benutzer?status=pending">Anzeigen</Link>
        </p>
      )}

      <form className="toolbar" role="search" aria-label="Benutzer filtern">
        <div className="field" style={{ flex: "2 1 240px" }}>
          <label htmlFor="q">Suche</label>
          <input id="q" name="q" type="search" defaultValue={q} placeholder="Name, E-Mail oder Mitgliedsnummer" />
        </div>
        <div className="field" style={{ flex: "1 1 160px" }}>
          <label htmlFor="status">Status</label>
          <select id="status" name="status" defaultValue={status}>
            <option value="">Alle</option>
            {Object.entries(STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
        <div className="field" style={{ flex: "1 1 160px" }}>
          <label htmlFor="rolle">Rolle</label>
          <select id="rolle" name="rolle" defaultValue={rolle}>
            <option value="">Alle</option>
            {(roles ?? []).map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn">
          Filtern
        </button>
      </form>

      {error && <p className="notice notice--error">Benutzer konnten nicht geladen werden: {error.message}</p>}

      <div className="table-wrap">
        <table className="table">
          <caption className="sr-only">Benutzerliste, {people.length} Einträge</caption>
          <thead>
            <tr>
              <th scope="col" style={{ width: "30%" }}>Name</th>
              <th scope="col" style={{ width: "18%" }}>Rolle</th>
              <th scope="col" style={{ width: "12%" }}>Klasse</th>
              <th scope="col" style={{ width: "14%" }}>Nr.</th>
              <th scope="col" style={{ width: "14%" }}>Austritt</th>
              <th scope="col" style={{ width: "12%" }}>Status</th>
            </tr>
          </thead>
          <tbody>
            {people.length === 0 && (
              <tr>
                <td colSpan={6} className="muted">
                  Keine Benutzer gefunden.
                </td>
              </tr>
            )}
            {people.map((p) => (
              <tr key={p.id}>
                <th scope="row">
                  <Link href={`/benutzer/${p.id}`}>{fullName(p)}</Link>
                  <div className="muted" style={{ fontSize: 12, fontWeight: 400 }}>
                    {p.email}
                  </div>
                </th>
                <td style={p.is_owner ? { color: "var(--role-owner)", fontWeight: 600 } : undefined}>{p.role?.name ?? "–"}</td>
                <td>{p.class_label ?? (p.class_level ? `${p.class_level}.` : "–")}</td>
                <td className="muted">{p.member_number}</td>
                <td>{p.is_owner ? "dauerhaft" : p.graduation_year ? `31.07.${p.graduation_year}` : "–"}</td>
                <td>
                  <StatusBadge status={p.status as MemberStatus} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
