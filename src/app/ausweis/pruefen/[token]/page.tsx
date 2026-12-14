import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Icon } from "@/components/Icon";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { can, requireUser } from "@/lib/auth";
import { avatarUrl } from "@/lib/avatar";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Prüfergebnis", robots: { index: false } };

const dFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "Europe/Berlin" });
const dtFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" });

interface CheckResult {
  valid: boolean;
  reason: string;
  name?: string;
  role?: string | null;
  class?: string | null;
  member_number?: string;
  is_owner?: boolean;
  valid_until?: string | null;
  area?: string | null;
  avatar_path?: string | null;
  last_scan?: string | null;
}

export default function ResultPage({ params }: { params: Promise<{ token: string }> }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Result params={params} />
    </Suspense>
  );
}

async function Result({ params }: { params: Promise<{ token: string }> }) {
  const user = await requireUser();
  if (!can(user, "badges.manage")) return <NoAccess permission="badges.manage" />;
  const { token } = await params;

  let r: CheckResult = { valid: false, reason: "Ungültiger Code." };
  if (/^[0-9a-f]{32}$/.test(token)) {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("check_badge", { p_token: token });
    r = error ? { valid: false, reason: `Prüfung fehlgeschlagen: ${error.message}` } : (data as CheckResult);
  }
  const photo = await avatarUrl(r.avatar_path);

  return (
    <>
      <section className={`check-result ${r.valid ? "check-result--ok" : "check-result--bad"}`} role="status" aria-live="assertive">
        <Icon name={r.valid ? "check" : "x"} size={44} strokeWidth={2.6} />
        <div>
          <p className="check-result__title">{r.valid ? "Ausweis gültig" : "Ausweis ungültig"}</p>
          {!r.valid && <p style={{ margin: 0 }}>{r.reason}</p>}
        </div>
      </section>

      {r.name !== undefined && (
        <section className="card" aria-label="Ausweisdaten">
          <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
            {photo ? (
              // eslint-disable-next-line @next/next/no-img-element -- signierte, kurzlebige Storage-URL
              <img src={photo} alt={`Profilfoto von ${r.name}`} className="badge-card__photo" style={{ width: 120, height: 150 }} />
            ) : (
              <div className="badge-card__photo badge-card__photo--empty" style={{ width: 120, height: 150 }}>kein Foto</div>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <span style={{ fontFamily: "var(--font-display)", fontSize: 24, fontWeight: 700 }}>{r.name}</span>
              <span className="text-soft">{[r.role, r.class ? `Klasse ${r.class}` : null, r.area].filter(Boolean).join(" · ")}</span>
              <span className="muted">Nr. {r.member_number}</span>
            </div>
          </div>
          <dl className="dl">
            <div><dt>Gültig bis</dt><dd>{r.is_owner ? "dauerhaft" : r.valid_until ? dFmt.format(new Date(r.valid_until)) : "ohne Ablauf"}</dd></div>
            <div><dt>Letzter gültiger Scan davor</dt><dd>{r.last_scan ? dtFmt.format(new Date(r.last_scan)) : "–"}</dd></div>
          </dl>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>Bitte das Foto mit der Person vergleichen.</p>
        </section>
      )}

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <Link href="/ausweis/pruefen" className="btn btn--primary">Nächsten Ausweis prüfen</Link>
        <Link href="/ausweis" className="btn">Zurück</Link>
      </div>
    </>
  );
}
