import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/PageSkeleton";
import { BadgeCard } from "@/components/badge/BadgeCard";
import { BadgeQr } from "@/app/ausweis/BadgeQr";
import { CARD_STATUS, roleColor } from "@/lib/badge";
import { loadBadgeDesign } from "@/lib/badge-design";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Besucherausweis", robots: { index: false, follow: false } };

const dtFmt = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

interface Visitor { card_number: string; name: string; org: string | null; purpose: string | null; valid_from: string; valid_until: string; status: string; usable: boolean }

/** Besucherausweis ohne Anmeldung: Der Link selbst ist der Zugang (zufälliger 32-stelliger Code). */
export default function VisitorPage({ params }: { params: Promise<{ code: string }> }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <VisitorBadge params={params} />
    </Suspense>
  );
}

async function VisitorBadge({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const supabase = await createClient();
  const valid = /^[0-9a-f]{32}$/.test(code);
  const [{ data }, design] = await Promise.all([
    valid ? supabase.rpc("visitor_badge", { p_link: code }) : Promise.resolve({ data: null }),
    loadBadgeDesign(supabase),
  ]);
  const v = data as Visitor | null;
  if (!v) {
    return (
      <section className="card" style={{ maxWidth: 520, margin: "40px auto" }}>
        <h1 className="page-title">Besucherausweis nicht gefunden</h1>
        <p className="muted">Der Link ist ungültig oder wurde durch einen neuen ersetzt. Bitte wende dich an den AK Technik.</p>
      </section>
    );
  }
  const expired = Date.parse(v.valid_until) < Date.parse(new Date().toISOString());
  const status = v.status !== "aktiv" ? CARD_STATUS[v.status] : expired ? { label: "Abgelaufen", tone: "neutral" } : null;
  return (
    <div style={{ maxWidth: 520, margin: "0 auto", display: "grid", gap: 16, paddingTop: 16 }}>
      <h1 className="page-title">Besucherausweis</h1>
      <BadgeCard
        design={design}
        color={roleColor(design.colors, false, "besucher")}
        kindLabel="BESUCHER"
        name={v.name}
        subline={[v.org, v.purpose].filter(Boolean).join(" · ")}
        initials={v.name.split(" ").map((w) => w.charAt(0)).join("").slice(0, 2).toUpperCase()}
        numbers={[{ label: "Karte", value: v.card_number }]}
        facts={[{ label: "Gültig", value: `${dtFmt.format(new Date(v.valid_from))} – ${dtFmt.format(new Date(v.valid_until))}` }]}
        status={status}
      />
      {v.usable ? (
        <section className="card" style={{ alignItems: "center", textAlign: "center" }}>
          <h2 className="card__title">Zum Vorzeigen</h2>
          <BadgeQr visitorLink={code} />
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>Den Code beim AK Technik vorzeigen. Er erneuert sich automatisch; Screenshots gelten nicht.</p>
        </section>
      ) : (
        <p className="notice notice--error">
          {v.status !== "aktiv" ? "Dieser Besucherausweis ist gesperrt." : expired ? "Dieser Besucherausweis ist abgelaufen." : `Dieser Besucherausweis gilt erst ab ${dtFmt.format(new Date(v.valid_from))} Uhr.`}
        </p>
      )}
    </div>
  );
}
