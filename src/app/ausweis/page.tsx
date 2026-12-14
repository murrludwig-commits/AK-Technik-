import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/PageSkeleton";
import { can, requireUser } from "@/lib/auth";
import { avatarUrl } from "@/lib/avatar";
import { badgeValidUntil } from "@/lib/badge";
import { fullName } from "@/lib/types";
import { BadgeQr } from "./BadgeQr";

export const metadata: Metadata = { title: "Mein Ausweis" };

const dFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "Europe/Berlin" });

export default function BadgePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Badge />
    </Suspense>
  );
}

async function Badge() {
  const user = await requireUser();
  const p = user.profile as typeof user.profile & { avatar_path: string | null };
  const photo = await avatarUrl(p.avatar_path);
  const until = badgeValidUntil(p);
  const initials = `${p.first_name.charAt(0)}${p.last_name.charAt(0)}`.toUpperCase() || "AK";
  // Ausweisart nach Rolle (Konzept §10.2): Owner-, Administrator-, Mitarbeiter-, Besucherausweis …
  const kind = (user.isOwner ? "Owner" : user.role?.name ?? "Mitglied").toUpperCase();

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>Digitaler Mitarbeiterausweis</p>
          <h1 className="page-title">Mein Ausweis</h1>
        </div>
        {can(user, "badges.manage") && (
          <Link href="/ausweis/pruefen" className="btn btn--primary">Ausweise prüfen</Link>
        )}
      </header>

      <div className="badge-layout">
        <article className={`badge-card${user.isOwner ? " badge-card--owner" : ""}`} aria-label="Ausweis">
          <div className="badge-card__band">
            <span style={{ fontFamily: "var(--font-display)", fontWeight: 700 }}>AK Technik</span>
            <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: 1 }}>{kind}</span>
          </div>
          <div className="badge-card__body">
            {photo ? (
              // eslint-disable-next-line @next/next/no-img-element -- signierte, kurzlebige Storage-URL
              <img src={photo} alt={`Profilfoto von ${fullName(p)}`} className="badge-card__photo" />
            ) : (
              <div className="badge-card__photo badge-card__photo--empty" aria-hidden="true">{initials}</div>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
              <span style={{ fontFamily: "var(--font-display)", fontSize: 20, fontWeight: 700 }}>{fullName(p)}</span>
              <span className="text-soft" style={{ fontSize: 14 }}>
                {[p.area, p.class_label ? `Klasse ${p.class_label}` : p.class_level ? `Klasse ${p.class_level}` : null].filter(Boolean).join(" · ") || user.role?.name}
              </span>
              <span className="muted" style={{ fontSize: 13 }}>Nr. {p.member_number}</span>
            </div>
          </div>
          <dl className="badge-card__facts">
            <div><dt>Rolle</dt><dd>{user.role?.name ?? "–"}</dd></div>
            <div><dt>Gültig bis</dt><dd>{user.isOwner ? "dauerhaft" : until ? dFmt.format(new Date(until)) : "ohne Ablauf"}</dd></div>
            <div><dt>Mitglied seit</dt><dd>{dFmt.format(new Date(p.entry_date))}</dd></div>
          </dl>
        </article>

        <section className="card" aria-labelledby="h-qr" style={{ alignItems: "center", textAlign: "center" }}>
          <h2 id="h-qr" className="card__title">Zum Vorzeigen</h2>
          <BadgeQr />
          <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
            Der Code enthält keine persönlichen Daten. Die Gültigkeit prüft der Server beim Scannen. Screenshots verfallen nach spätestens 90 Sekunden.
          </p>
        </section>
      </div>

      {!photo && (
        <p className="notice notice--info">
          Noch kein Profilfoto – lade eins unter <Link href="/profil">Profil</Link> hoch, damit dein Ausweis beim Prüfen erkannt werden kann.
        </p>
      )}
    </>
  );
}
