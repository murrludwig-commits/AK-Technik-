import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { can, requireUser } from "@/lib/auth";
import { SCAN_METHOD } from "@/lib/badge";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Scanprotokoll" };

type Search = Promise<{ nur?: string; karte?: string }>;
const dtFmt = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Europe/Berlin" });

interface Scan { scanned_at: string; valid: boolean; reason: string; method: string; card_number: string | null; name: string; scanned_by_name: string }

export default function ScanLogPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ScanLog searchParams={searchParams} />
    </Suspense>
  );
}

async function ScanLog({ searchParams }: { searchParams: Search }) {
  const user = await requireUser();
  if (!can(user, "badges.manage")) return <NoAccess permission="badges.manage" />;
  const { nur = "", karte = "" } = await searchParams;
  const card = /^K-\d{5}$/i.test(karte) ? karte.toUpperCase() : "";
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("badge_scan_log", { p_only_invalid: nur === "ungueltig", p_card: card, p_limit: 300 });
  const scans = (data ?? []) as Scan[];
  const qs = new URLSearchParams({ ...(nur ? { nur } : {}), ...(card ? { karte: card } : {}) }).toString();

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/ausweis/verwaltung">Ausweise verwalten</Link></p>
          <h1 className="page-title">Scanprotokoll</h1>
        </div>
        <a className="btn" href={`/ausweis/protokoll/export${qs ? `?${qs}` : ""}`}>Export (CSV)</a>
      </header>
      <form className="toolbar" aria-label="Protokoll filtern">
        <div className="field" style={{ flex: "0 1 200px" }}>
          <label htmlFor="nur">Ergebnis</label>
          <select id="nur" name="nur" defaultValue={nur}>
            <option value="">Alle Scans</option>
            <option value="ungueltig">Nur ungültige</option>
          </select>
        </div>
        <div className="field" style={{ flex: "0 1 180px" }}>
          <label htmlFor="karte">Kartennummer</label>
          <input id="karte" name="karte" defaultValue={card} placeholder="K-00012" maxLength={8} />
        </div>
        <button type="submit" className="btn">Filtern</button>
        {(nur || card) && <Link href="/ausweis/protokoll" className="btn">Zurücksetzen</Link>}
      </form>
      {error && <p className="notice notice--error">Protokoll konnte nicht geladen werden: {error.message}</p>}
      {!error && scans.length === 0 && <p className="muted">Keine Scans in dieser Ansicht.</p>}
      {scans.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th scope="col">Zeit</th><th scope="col">Ergebnis</th><th scope="col">Name / Karte</th><th scope="col">Art</th><th scope="col">Geprüft von</th></tr></thead>
            <tbody>
              {scans.map((s, i) => (
                <tr key={i}>
                  <td>{dtFmt.format(new Date(s.scanned_at))}</td>
                  <td><span className={`chip chip--${s.valid ? "ok" : "error"}`}>{s.valid ? "gültig" : "ungültig"}</span>{!s.valid && <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>{s.reason}</div>}</td>
                  <td>{s.name}{s.card_number && <><br /><Link href={`/ausweis/protokoll?karte=${s.card_number}`} className="muted" style={{ fontSize: 12 }}>{s.card_number}</Link></>}</td>
                  <td>{SCAN_METHOD[s.method] ?? s.method}</td>
                  <td>{s.scanned_by_name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
