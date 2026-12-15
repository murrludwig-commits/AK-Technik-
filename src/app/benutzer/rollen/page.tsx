import type { Metadata } from "next";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { Field } from "@/components/form/Field";
import { can, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { Permission, Role } from "@/lib/types";
import { createRole, deleteRole, toggleRolePermission } from "../actions";
import { BenutzerTabs } from "../Tabs";

export const metadata: Metadata = { title: "Rollen & Rechte" };

export default function RolesPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Roles />
    </Suspense>
  );
}

async function Roles() {
  const user = await requireUser();
  if (!can(user, "roles.manage")) return <NoAccess permission="roles.manage" />;

  const supabase = await createClient();
  const [{ data: roles }, { data: permissions }, { data: rolePerms }, { data: members }] = await Promise.all([
    supabase.from("roles").select("*").order("sort").order("name"),
    supabase.from("permissions").select("*").order("sort"),
    supabase.from("role_permissions").select("role_id, permission_key"),
    supabase.from("profiles").select("role_id"),
  ]);
  const perms = (permissions ?? []) as Permission[];
  const granted = new Set((rolePerms ?? []).map((r) => `${r.role_id}:${r.permission_key}`));
  const memberCount = new Map<string, number>();
  for (const m of members ?? []) if (m.role_id) memberCount.set(m.role_id, (memberCount.get(m.role_id) ?? 0) + 1);
  const categories = [...new Set(perms.map((p) => p.category))];

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>Verwaltung</p>
          <h1 className="page-title">Rollen &amp; Rechte</h1>
        </div>
      </header>
      <BenutzerTabs user={user} current="rollen" />
      <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
        Rechte für Module, die noch im Aufbau sind, lassen sich schon festlegen. Sie wirken, sobald das Modul fertig ist (Phase in Klammern).
      </p>

      {((roles ?? []) as Role[]).map((role) => {
        const locked = role.key === "owner" || (role.key === "admin" && !user.isOwner);
        const count = memberCount.get(role.id) ?? 0;
        return (
          <section key={role.id} className="card" aria-labelledby={`role-${role.id}`}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "baseline" }}>
              <h2 id={`role-${role.id}`} className="card__title">{role.name}</h2>
              <span className="muted" style={{ fontSize: 13 }}>
                {count} Benutzer · {role.is_system ? "Standardrolle" : "Eigene Rolle"}
              </span>
            </div>
            {role.description && <p className="text-soft" style={{ margin: 0, fontSize: 14 }}>{role.description}</p>}
            {role.key === "owner" ? (
              <p className="notice notice--info">Der Owner hat immer alle Rechte.</p>
            ) : locked ? (
              <p className="notice notice--info">Administratorrechte legt nur der Owner fest.</p>
            ) : (
              <ActionForm action={toggleRolePermission} submitLabel="Rechte speichern" variant="secondary">
                <input type="hidden" name="role_id" value={role.id} />
                {categories.map((cat) => (
                  <fieldset key={cat} style={{ border: 0, padding: 0, margin: 0 }}>
                    <legend className="field-label" style={{ marginBottom: 4 }}>{cat}</legend>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: "0 16px" }}>
                      {perms.filter((p) => p.category === cat).map((p) => (
                        <label key={p.key} className="check">
                          <input type="checkbox" name="permission" value={p.key} defaultChecked={granted.has(`${role.id}:${p.key}`)} />
                          <span>
                            {p.label}
                            {p.phase > 1 && <span className="muted"> (Phase {p.phase})</span>}
                          </span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                ))}
              </ActionForm>
            )}
            {!role.is_system && count === 0 && (
              <ActionForm action={deleteRole} submitLabel="Rolle löschen" variant="danger">
                <input type="hidden" name="role_id" value={role.id} />
              </ActionForm>
            )}
          </section>
        );
      })}

      <section className="card" aria-labelledby="h-neue-rolle">
        <h2 id="h-neue-rolle" className="card__title">Neue Rolle</h2>
        <ActionForm action={createRole} submitLabel="Rolle anlegen">
          <div className="form__row">
            <Field label="Name" name="name" required maxLength={60} hint="Zum Beispiel Lichttechnik-Leitung" />
            <Field label="Beschreibung (optional)" name="description" maxLength={200} />
          </div>
        </ActionForm>
      </section>
    </>
  );
}
