import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/PageSkeleton";
import { StatusBadge } from "@/components/StatusBadge";
import { ActionForm } from "@/components/form/ActionForm";
import { Field } from "@/components/form/Field";
import { signOut } from "@/app/auth-actions";
import { requireUser } from "@/lib/auth";
import { fullName } from "@/lib/types";
import { MIN_PASSWORD_LENGTH } from "@/lib/validation";
import { changePassword, signOutMyDevice, updateOwnProfile } from "./actions";
import { deviceLabel } from "@/lib/devices";
import { createClient } from "@/lib/supabase/server";
import { uploadAvatar } from "@/app/ausweis/actions";
import { avatarUrl } from "@/lib/avatar";

export const metadata: Metadata = { title: "Profil" };

const dateFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "long", timeZone: "Europe/Berlin" });

export default function ProfilePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ProfileContent />
    </Suspense>
  );
}

async function ProfileContent() {
  const user = await requireUser();
  const p = user.profile;
  const photo = await avatarUrl((p as typeof p & { avatar_path: string | null }).avatar_path);

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>Mein Konto</p>
          <h1 className="page-title">{fullName(p)}</h1>
        </div>
        <form action={signOut}>
          <button type="submit" className="btn">Abmelden</button>
        </form>
      </header>

      <div className="grid">
        <section className="card" aria-labelledby="h-meine-daten">
          <h2 id="h-meine-daten" className="card__title">Meine Daten</h2>
          <dl className="dl">
            <div><dt>Rolle</dt><dd style={user.isOwner ? { color: "var(--role-owner)" } : undefined}>{user.role?.name ?? "–"}</dd></div>
            <div><dt>Status</dt><dd><StatusBadge status={p.status} /></dd></div>
            <div><dt>Mitgliedsnummer</dt><dd>{p.member_number}</dd></div>
            <div><dt>Klasse</dt><dd>{p.class_label ?? p.class_level ?? "–"}</dd></div>
            <div><dt>E-Mail</dt><dd style={{ wordBreak: "break-all" }}>{p.email}</dd></div>
            <div><dt>Mitglied seit</dt><dd>{dateFmt.format(new Date(p.entry_date))}</dd></div>
            <div>
              <dt>Austritt</dt>
              <dd>{user.isOwner ? (p.graduation_year ? `bleibt als Owner – ab 1. August ${p.graduation_year} unsichtbar` : "dauerhaft (Owner)") : p.graduation_year ? `31. Juli ${p.graduation_year}` : "–"}</dd>
            </div>
          </dl>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            Name und Rolle ändern Administratoren bzw. der Owner. Deine Klasse kannst du selbst ändern.
          </p>
          <Link href="/profil/klasse/aendern" className="btn" style={{ alignSelf: "flex-start" }}>Klasse ändern</Link>
          <Link href="/profil/sicherheit" className="btn" style={{ alignSelf: "flex-start" }}>Sicherheit: Zwei-Faktor, PIN, Passkeys</Link>
          <Link href="/profil/datenschutz" className="btn" style={{ alignSelf: "flex-start" }}>Datenschutz: Daten herunterladen, Einwilligungen, Löschung</Link>
        </section>

        <section className="card" aria-labelledby="h-foto">
          <h2 id="h-foto" className="card__title">Profilfoto</h2>
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element -- signierte, kurzlebige Storage-URL
            <img src={photo} alt="Dein Profilfoto" className="badge-card__photo" />
          ) : (
            <p className="muted" style={{ margin: 0, fontSize: 14 }}>Noch kein Foto. Es erscheint auf deinem Ausweis.</p>
          )}
          <ActionForm action={uploadAvatar} submitLabel="Foto speichern">
            <Field label="Foto auswählen" name="avatar" type="file" accept="image/jpeg,image/png,image/webp" required hint="Gut erkennbares Gesicht, JPG/PNG/WebP, max. 3 MB" />
          </ActionForm>
        </section>

        <section className="card" aria-labelledby="h-kontakt">
          <h2 id="h-kontakt" className="card__title">Kontakt</h2>
          <ActionForm action={updateOwnProfile} submitLabel="Speichern">
            <Field label="Telefonnummer" name="phone" type="tel" autoComplete="tel" defaultValue={p.phone ?? ""} maxLength={40} />
            <label className="check">
              <input type="checkbox" name="phone_visible" defaultChecked={p.phone_visible} />
              Telefonnummer für andere Mitglieder sichtbar
            </label>
          </ActionForm>
        </section>

        <section className="card" aria-labelledby="h-geraete">
          <h2 id="h-geraete" className="card__title">Meine Geräte</h2>
          <Suspense fallback={<p className="muted" style={{ margin: 0 }}>Wird geladen …</p>}>
            <MyDevices />
          </Suspense>
        </section>

        <section className="card" aria-labelledby="h-passwort">
          <h2 id="h-passwort" className="card__title">Passwort ändern</h2>
          <ActionForm action={changePassword} submitLabel="Passwort ändern">
            <Field label="Neues Passwort" name="password" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD_LENGTH} hint={`Mindestens ${MIN_PASSWORD_LENGTH} Zeichen`} />
            <Field label="Neues Passwort wiederholen" name="password_repeat" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD_LENGTH} />
          </ActionForm>
        </section>
      </div>
    </>
  );
}

const devFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" });

/** Angemeldete Geräte der Person; ein verlorenes Gerät lässt sich hier abmelden. */
async function MyDevices() {
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_sessions");
  const rows = (data ?? []) as { id: string; seit: string; aktiv: string; geraet: string | null; ip: string | null; aktuell: boolean }[];
  if (rows.length === 0) return <p className="muted" style={{ margin: 0 }}>Keine Geräte gefunden.</p>;
  return (
    <>
      <ul className="list">
        {rows.map((r) => (
          <li key={r.id} className="list__row" style={{ alignItems: "center", gap: 10 }}>
            <span style={{ flex: 1 }}>
              {deviceLabel(r.geraet)} {r.aktuell && <span className="chip chip--ok">dieses Gerät</span>}
              <br /><span className="muted" style={{ fontSize: 12 }}>angemeldet {devFmt.format(new Date(r.seit))} · zuletzt aktiv {devFmt.format(new Date(r.aktiv))}</span>
            </span>
            {!r.aktuell && (
              <ActionForm action={signOutMyDevice} submitLabel="Abmelden" variant="secondary" className="form form--inline">
                <input type="hidden" name="session" value={r.id} />
              </ActionForm>
            )}
          </li>
        ))}
      </ul>
      {rows.some((r) => !r.aktuell) && (
        <ActionForm action={signOutMyDevice} submitLabel="Alle anderen Geräte abmelden" variant="secondary">
          <input type="hidden" name="all" value="true" />
        </ActionForm>
      )}
    </>
  );
}
