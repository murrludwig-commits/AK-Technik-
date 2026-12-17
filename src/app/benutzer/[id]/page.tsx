import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { StatusBadge } from "@/components/StatusBadge";
import { ActionForm } from "@/components/form/ActionForm";
import { Field, SelectField } from "@/components/form/Field";
import { can, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fullName, type Permission, type Profile, type Role } from "@/lib/types";
import { extendMembership, resetMfa, setOverride, setPersonType, setRole, setStatus, updateMember } from "../actions";

export const metadata: Metadata = { title: "Benutzer" };

const dateFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "Europe/Berlin" });
const fmt = (d: string | null) => (d ? dateFmt.format(new Date(d)) : "–");

export default function UserDetailPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <UserDetail params={params} />
    </Suspense>
  );
}

async function UserDetail({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireUser();
  if (!can(me, "users.view")) return <NoAccess permission="users.view" />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();

  const supabase = await createClient();
  const [{ data: row }, { data: roles }, { data: permissions }, { data: overrides }] = await Promise.all([
    supabase.from("profiles").select("*, role:roles(*)").eq("id", id).maybeSingle(),
    supabase.from("roles").select("*").order("sort"),
    supabase.from("permissions").select("*").order("sort"),
    supabase.from("user_permission_overrides").select("permission_key, granted, expires_at").eq("user_id", id),
  ]);
  if (!row) notFound();
  const { role, ...p } = row as Profile & { role: Role | null };
  const allRoles = (roles ?? []) as Role[];
  const perms = (permissions ?? []) as Permission[];

  const isAdminTarget = role?.key === "admin";
  const protectedTarget = p.is_owner || (isAdminTarget && !me.isOwner);
  const mayManage = can(me, "users.manage") && !protectedTarget;
  const isSelf = me.id === p.id;
  const assignableRoles = allRoles.filter((r) => r.key !== "owner" && (r.key !== "admin" || me.isOwner));

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>
            <Link href="/benutzer">Benutzer</Link> / {p.member_number}
          </p>
          <h1 className="page-title">{fullName(p)}</h1>
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          {p.is_owner && <span className="chip chip--warn">Owner</span>}
          <StatusBadge status={p.status} />
        </div>
      </header>

      {protectedTarget && (
        <p className="notice notice--info">
          {p.is_owner ? "Der Owner kann nur von sich selbst geändert werden." : "Administratoren verwaltet nur der Owner."}
        </p>
      )}

      <div className="grid">
        <section className="card" aria-labelledby="h-daten">
          <h2 id="h-daten" className="card__title">Stammdaten</h2>
          {mayManage ? (
            <ActionForm action={updateMember} submitLabel="Speichern">
              <input type="hidden" name="user_id" value={p.id} />
              <div className="form__row">
                <Field label="Vorname" name="first_name" defaultValue={p.first_name} required maxLength={60} />
                <Field label="Nachname" name="last_name" defaultValue={p.last_name} required maxLength={60} />
              </div>
              <div className="form__row">
                <Field label="Klassenstufe" name="class_level" type="number" min={1} max={13} defaultValue={p.class_level ?? ""} />
                <Field label="Klasse" name="class_label" defaultValue={p.class_label ?? ""} maxLength={10} />
              </div>
              <div className="form__row">
                <Field
                  label="Abschlussjahr"
                  name="graduation_year"
                  type="number"
                  min={2000}
                  max={2100}
                  defaultValue={p.graduation_year ?? ""}
                  hint="Austritt am 31. Juli dieses Jahres. Leer = aus Klassenstufe berechnen."
                />
                <Field label="Aufgabenbereich" name="area" defaultValue={p.area ?? ""} maxLength={80} />
              </div>
            </ActionForm>
          ) : null}
          {mayManage && (
            <ActionForm action={setPersonType} submitLabel="Art speichern" variant="secondary">
              <input type="hidden" name="user_id" value={p.id} />
              <SelectField
                label="Art"
                name="person_type"
                defaultValue={p.person_type ?? ""}
                required
                hint="Lehrer/innen können sich nicht selbst als Lehrer eintragen – das stellst du hier um. Lehrer/innen werden nie automatisch entfernt."
              >
                <option value="" disabled>Bitte wählen</option>
                <option value="schueler">Schüler/in</option>
                <option value="lehrer">Lehrer/in</option>
              </SelectField>
            </ActionForm>
          )}
          {!mayManage && (
            <dl className="dl">
              <div><dt>Art</dt><dd>{p.person_type === "lehrer" ? "Lehrer/in" : p.person_type === "schueler" ? "Schüler/in" : "–"}</dd></div>
              <div><dt>Klasse</dt><dd>{p.class_label ?? p.class_level ?? "–"}</dd></div>
              <div><dt>Abschlussjahr</dt><dd>{p.graduation_year ?? "–"}</dd></div>
              <div><dt>Aufgabenbereich</dt><dd>{p.area ?? "–"}</dd></div>
            </dl>
          )}
        </section>

        <section className="card" aria-labelledby="h-mitglied">
          <h2 id="h-mitglied" className="card__title">Mitgliedschaft</h2>
          <dl className="dl">
            <div><dt>E-Mail</dt><dd style={{ wordBreak: "break-all" }}>{p.email ?? "–"}</dd></div>
            <div><dt>Telefon</dt><dd>{p.phone ?? "–"}{p.phone && !p.phone_visible ? " (verborgen)" : ""}</dd></div>
            <div><dt>Rolle</dt><dd>{role?.name ?? "–"}</dd></div>
            <div><dt>Eintritt</dt><dd>{fmt(p.entry_date)}</dd></div>
            <div><dt>Austritt</dt><dd>{p.is_owner ? "dauerhaft" : p.exit_date ? fmt(p.exit_date) : p.graduation_year ? `31.07.${p.graduation_year} (geplant)` : "–"}</dd></div>
            <div><dt>Verlängert bis</dt><dd>{fmt(p.membership_extended_until)}</dd></div>
          </dl>

          {mayManage && !isSelf && (
            <ActionForm action={setRole} submitLabel="Rolle ändern" variant="secondary">
              <input type="hidden" name="user_id" value={p.id} />
              <SelectField label="Rolle" name="role_id" defaultValue={p.role_id ?? ""} required>
                <option value="" disabled>Bitte wählen</option>
                {assignableRoles.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </SelectField>
            </ActionForm>
          )}

          {mayManage && !isSelf && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
              {(p.status === "pending" || p.status === "blocked" || p.status === "alumni") && (
                <StatusButton id={p.id} status="active" label={p.status === "pending" ? "Freigeben" : p.status === "alumni" ? "Wieder aufnehmen" : "Entsperren"} />
              )}
              {p.status !== "blocked" && <StatusButton id={p.id} status="blocked" label="Sperren" danger />}
              {p.status === "active" && <StatusButton id={p.id} status="alumni" label="Archivieren (ehemalig)" />}
            </div>
          )}

          {me.isOwner && !p.is_owner && (
            <ActionForm action={extendMembership} submitLabel="Verlängerung speichern" variant="secondary">
              <input type="hidden" name="user_id" value={p.id} />
              <Field
                label="Mitgliedschaft verlängern bis (nur Owner)"
                name="until"
                type="date"
                defaultValue={p.membership_extended_until ?? ""}
                hint="Leer lassen und speichern entfernt die Verlängerung."
              />
            </ActionForm>
          )}
        </section>
      </div>

      {mayManage && !isSelf && (
        <Suspense fallback={null}>
          <MfaReset userId={p.id} />
        </Suspense>
      )}

      {can(me, "roles.manage") && !p.is_owner && (!isAdminTarget || me.isOwner) && (
        <section className="card" aria-labelledby="h-rechte">
          <h2 id="h-rechte" className="card__title">Individuelle Rechte</h2>
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            Abweichend von der Rolle – zusätzlich erlauben oder entziehen, auf Wunsch befristet.
          </p>
          {(overrides ?? []).length > 0 && (
            <ul className="list">
              {(overrides ?? []).map((o) => (
                <li key={o.permission_key} className="list__row">
                  <span>{perms.find((x) => x.key === o.permission_key)?.label ?? o.permission_key}</span>
                  <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <span className={`chip ${o.granted ? "chip--ok" : "chip--error"}`}>{o.granted ? "erlaubt" : "entzogen"}</span>
                    <span className="muted" style={{ fontSize: 12 }}>{o.expires_at ? `bis ${fmt(o.expires_at)}` : "unbefristet"}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <ActionForm action={setOverride} submitLabel="Recht speichern" variant="secondary">
            <input type="hidden" name="user_id" value={p.id} />
            <div className="form__row">
              <SelectField label="Recht" name="permission" required defaultValue="">
                <option value="" disabled>Bitte wählen</option>
                {perms.map((x) => (
                  <option key={x.key} value={x.key}>{x.category}: {x.label}</option>
                ))}
              </SelectField>
              <SelectField label="Aktion" name="mode" required defaultValue="grant">
                <option value="grant">Zusätzlich erlauben</option>
                <option value="deny">Entziehen</option>
                <option value="remove">Ausnahme entfernen</option>
              </SelectField>
              <Field label="Gültig bis (optional)" name="expires_at" type="date" />
            </div>
          </ActionForm>
        </section>
      )}
    </>
  );
}

function StatusButton({ id, status, label, danger }: { id: string; status: string; label: string; danger?: boolean }) {
  return (
    <ActionForm action={setStatus} submitLabel={label} pendingLabel="…" variant={danger ? "danger" : "secondary"}>
      <input type="hidden" name="user_id" value={id} />
      <input type="hidden" name="status" value={status} />
    </ActionForm>
  );
}

/** Zwei-Faktor-Anmeldung zurücksetzen, wenn die Person ihr Handy mit der Code-App verloren hat. */
async function MfaReset({ userId }: { userId: string }) {
  const supabase = await createClient();
  const { data: enabled } = await supabase.rpc("user_mfa_enabled", { p_user: userId });
  if (!enabled) return null;
  return (
    <section className="card" aria-labelledby="h-mfa">
      <h2 id="h-mfa" className="card__title">Zwei-Faktor-Anmeldung <span className="chip chip--ok">an</span></h2>
      <ActionForm action={resetMfa} submitLabel="Zurücksetzen" variant="danger">
        <input type="hidden" name="user_id" value={userId} />
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>Nur, wenn die Person keinen Zugriff mehr auf ihre Code-App hat. Alle Geräte werden abgemeldet; danach meldet sie sich nur mit Passwort an und richtet die App neu ein.</p>
        <label className="check"><input type="checkbox" name="confirm" required /> Identität der Person geprüft</label>
      </ActionForm>
    </section>
  );
}
