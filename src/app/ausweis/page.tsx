import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { BadgeCard } from "@/components/badge/BadgeCard";
import { can, requireUser } from "@/lib/auth";
import { avatarUrl } from "@/lib/avatar";
import { CARD_STATUS, badgeValidUntil, roleColor } from "@/lib/badge";
import { loadBadgeDesign } from "@/lib/badge-design";
import { createClient } from "@/lib/supabase/server";
import { fullName } from "@/lib/types";
import { BadgeQr } from "./BadgeQr";
import { reportLost } from "./actions";

export const metadata: Metadata = { title: "Mein Ausweis" };

const dFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "Europe/Berlin" });

type Search = Promise<{ ok?: string }>;

export default function BadgePage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Badge searchParams={searchParams} />
    </Suspense>
  );
}

async function Badge({ searchParams }: { searchParams: Search }) {
  const user = await requireUser();
  const { ok } = await searchParams;
  const p = user.profile as typeof user.profile & { avatar_path: string | null };
  const supabase = await createClient();
  const [photo, design, { data: card }] = await Promise.all([
    avatarUrl(p.avatar_path),
    loadBadgeDesign(supabase),
    supabase.rpc("my_badge"),
  ]);
  const c = card as { card_number: string; status: string; reason: string | null } | null;
  const until = badgeValidUntil(p);
  const initials = `${p.first_name.charAt(0)}${p.last_name.charAt(0)}`.toUpperCase() || "AK";
  // Ausweisart nach Rolle (Konzept §10.2): Owner-, Administrator-, Mitarbeiter-, Mitgliedsausweis
  const kind = (user.isOwner ? "Owner" : user.role?.name ?? "Mitglied").toUpperCase();
  const usable = c?.status === "aktiv";
  const manage = can(user, "badges.manage");

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>Digitaler Mitarbeiterausweis</p>
          <h1 className="page-title">Mein Ausweis</h1>
        </div>
        {manage && (
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <Link href="/ausweis/pruefen" className="btn btn--primary">Ausweise prüfen</Link>
            <Link href="/ausweis/verwaltung" className="btn">Verwaltung</Link>
          </div>
        )}
      </header>

      {ok === "verloren" && <p role="status" className="notice notice--ok">Verlust gemeldet. Dein Ausweis ist gesperrt; die Admins wurden informiert und stellen dir einen neuen aus.</p>}
      {c?.status === "verloren" && ok !== "verloren" && <p className="notice notice--error">Dein Ausweis ist als verloren gemeldet und gesperrt. Ein Admin muss ihn neu ausstellen.</p>}
      {c?.status === "gesperrt" && <p className="notice notice--error">Dein Ausweis ist gesperrt{c.reason ? `: ${c.reason}` : "."} Wende dich an einen Admin.</p>}
      {!c && <p className="notice notice--info">Ein Ausweis wird ausgestellt, sobald dein Konto freigegeben ist.</p>}

      <div className="badge-layout">
        <BadgeCard
          design={design}
          color={roleColor(design.colors, user.isOwner, user.role?.key)}
          kindLabel={kind}
          name={fullName(p)}
          subline={[p.area, p.class_label ? `Klasse ${p.class_label}` : p.class_level ? `Klasse ${p.class_level}` : null].filter(Boolean).join(" · ") || user.role?.name}
          photoUrl={photo}
          initials={initials}
          numbers={[{ label: "Mitglied", value: p.member_number }, ...(c ? [{ label: "Karte", value: c.card_number }] : [])]}
          facts={[
            { label: "Rolle", value: user.role?.name ?? (user.isOwner ? "Owner" : "–") },
            { label: "Gültig bis", value: user.isOwner ? "dauerhaft" : until ? dFmt.format(new Date(until)) : "ohne Ablauf" },
            { label: "Mitglied seit", value: dFmt.format(new Date(p.entry_date)) },
          ]}
          status={c && c.status !== "aktiv" ? CARD_STATUS[c.status] : null}
        />

        {usable && (
          <section className="card" aria-labelledby="h-qr" style={{ alignItems: "center", textAlign: "center" }}>
            <h2 id="h-qr" className="card__title">Zum Vorzeigen</h2>
            <BadgeQr />
            <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
              Der Code enthält keine persönlichen Daten. Die Gültigkeit prüft der Server beim Scannen. Screenshots verfallen nach spätestens 90 Sekunden,
              und die laufende Uhr auf dem Ausweis zeigt, dass er live ist.
            </p>
          </section>
        )}
      </div>

      {!photo && (
        <p className="notice notice--info">
          Noch kein Profilfoto – lade eins unter <Link href="/profil">Profil</Link> hoch, damit dein Ausweis beim Prüfen erkannt werden kann.
        </p>
      )}

      {c && c.status !== "verloren" && (
        <section className="card" aria-labelledby="h-verlust">
          <h2 id="h-verlust" className="card__title">Ausweis verloren?</h2>
          <p className="muted" style={{ marginTop: 0, fontSize: 14 }}>
            Wenn deine gedruckte Karte weg ist oder jemand dein Handy hat: Melde den Verlust. Der Ausweis wird sofort gesperrt, die Admins werden informiert und stellen dir einen neuen aus.
          </p>
          <ActionForm action={reportLost} submitLabel="Verlust melden und sperren" variant="danger">
            <label className="check"><input type="checkbox" name="confirm" value="1" required /> Ja, mein Ausweis ist verloren – bitte sperren.</label>
          </ActionForm>
        </section>
      )}

      <p className="muted" style={{ fontSize: 13 }}>
        Apple Wallet: Dafür braucht der AK ein kostenpflichtiges Apple-Entwicklerkonto mit Zertifikat. Das ist noch nicht eingerichtet; bis dahin gilt der Ausweis hier in der App.
      </p>
    </>
  );
}
