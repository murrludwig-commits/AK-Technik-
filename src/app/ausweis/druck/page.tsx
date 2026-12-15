import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { PrintButton } from "@/components/PrintButton";
import { BadgeCard } from "@/components/badge/BadgeCard";
import { BadgeImageButton } from "@/components/badge/BadgeImageButton";
import { can, requireUser } from "@/lib/auth";
import { avatarUrl } from "@/lib/avatar";
import { printCheckPath, roleColor } from "@/lib/badge";
import { loadBadgeDesign } from "@/lib/badge-design";
import { requestOrigin } from "@/lib/origin";
import { qrSvg } from "@/lib/qr";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Ausweise drucken" };

type Search = Promise<{ k?: string | string[] }>;
const dFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "Europe/Berlin" });
const dtFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" });

interface PrintCard {
  id: string; card_number: string; kind: "mitglied" | "besucher"; status: string; print_code: string; name: string;
  member_number: string | null; is_owner: boolean; role: string | null; role_key: string | null; class: string | null;
  area: string | null; avatar_path: string | null; entry_date: string | null; valid_until: string | null; valid_from: string | null;
  visitor_org: string | null; visitor_purpose: string | null;
}

export default function PrintPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Print searchParams={searchParams} />
    </Suspense>
  );
}

async function Print({ searchParams }: { searchParams: Search }) {
  const user = await requireUser();
  if (!can(user, "badges.manage")) return <NoAccess permission="badges.manage" />;
  const raw = (await searchParams).k;
  const ids = [...new Set((Array.isArray(raw) ? raw : raw ? raw.split(",") : []).filter((x) => /^[0-9a-f-]{36}$/.test(x)))].slice(0, 60);
  if (!ids.length) {
    return <p className="notice notice--info">Keine Karten gewählt. <Link href="/ausweis/verwaltung">Zur Verwaltung</Link></p>;
  }
  const supabase = await createClient();
  const [{ data, error }, design, origin] = await Promise.all([
    supabase.rpc("badge_print_data", { p_cards: ids, p_mark_printed: true }),
    loadBadgeDesign(supabase),
    requestOrigin(),
  ]);
  if (error) return <p className="notice notice--error">Karten konnten nicht geladen werden: {error.message}</p>;
  const cards = await Promise.all(((data ?? []) as PrintCard[]).map(async (c) => {
    const url = `${origin}${printCheckPath(c.print_code)}`;
    return { ...c, url, svg: await qrSvg(url, 132), photo: await avatarUrl(c.avatar_path) };
  }));

  return (
    <>
      <header className="page-header no-print">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/ausweis/verwaltung">Ausweise verwalten</Link></p>
          <h1 className="page-title">Ausweise drucken ({cards.length})</h1>
        </div>
        <PrintButton label="Drucken / als PDF" />
      </header>
      <p className="muted no-print" style={{ margin: 0, fontSize: 14 }}>
        Format: Scheckkarte 85,6 × 54 mm. Der QR-Code ist der feste Karten-Code – bei Verlust oder „Neu ausstellen“ wird er sofort ungültig.
        Druck wird im Protokoll vermerkt.
      </p>
      {cards.some((c) => c.status !== "aktiv") && <p className="notice notice--warn no-print">Achtung: Gesperrte oder verlorene Karten sind beim Prüfen ungültig.</p>}

      <div className="print-sheet">
        {cards.map((c) => {
          const visitor = c.kind === "besucher";
          const color = roleColor(design.colors, c.is_owner, c.role_key);
          const until = visitor
            ? `${c.valid_from ? dtFmt.format(new Date(c.valid_from)) : ""} – ${c.valid_until ? dtFmt.format(new Date(c.valid_until)) : ""}`
            : c.is_owner ? "dauerhaft" : c.valid_until ? dFmt.format(new Date(c.valid_until)) : "ohne Ablauf";
          const subline = visitor
            ? [c.visitor_org, c.visitor_purpose].filter(Boolean).join(" · ")
            : [c.area, c.class ? `Klasse ${c.class}` : null].filter(Boolean).join(" · ") || c.role || "";
          const initials = c.name.split(" ").map((w) => w.charAt(0)).join("").slice(0, 2).toUpperCase();
          return (
            <div key={c.id} className="print-sheet__item">
              <BadgeCard
                variant="print"
                design={design}
                color={color}
                kindLabel={(visitor ? "Besucher" : c.role ?? "Mitglied").toUpperCase()}
                name={c.name}
                subline={subline}
                photoUrl={c.photo}
                initials={initials}
                numbers={[...(c.member_number ? [{ label: "Mitglied", value: c.member_number }] : []), { label: "Karte", value: c.card_number }]}
                facts={[{ label: visitor ? "Gültig" : "Gültig bis", value: until }]}
                qr={<span className="badge-card__qrsvg" dangerouslySetInnerHTML={{ __html: c.svg }} aria-label={`Prüf-Code der Karte ${c.card_number}`} role="img" />}
              />
              <BadgeImageButton data={{
                fileName: `Ausweis-${c.card_number}.png`, title: design.title, subtitle: design.subtitle, logoUrl: design.logoUrl,
                color, kindLabel: (visitor ? "Besucher" : c.role ?? "Mitglied").toUpperCase(), name: c.name, subline,
                lines: [...(c.member_number ? [`Mitglied ${c.member_number}`] : []), `Karte ${c.card_number}`, `${visitor ? "Gültig" : "Gültig bis"}: ${until}`],
                photoUrl: c.photo, qrText: c.url,
              }} />
            </div>
          );
        })}
      </div>
    </>
  );
}
