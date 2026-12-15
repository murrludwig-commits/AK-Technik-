import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { Field } from "@/components/form/Field";
import { can, requireUser } from "@/lib/auth";
import { CARD_STATUS, ROLE_COLOR_KEYS, ROLE_COLOR_LABEL, visitorPath } from "@/lib/badge";
import { loadBadgeDesign } from "@/lib/badge-design";
import { createClient } from "@/lib/supabase/server";
import { createVisitor, issueCard, reissueCard, saveDesign, setCardStatus } from "../actions";
import { CopyLink } from "./CopyLink";

export const metadata: Metadata = { title: "Ausweise verwalten" };

type Search = Promise<{ ok?: string; karte?: string }>;
const dFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeZone: "Europe/Berlin" });
const dtFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" });

const NOTICES: Record<string, string> = {
  gesperrt: "Karte gesperrt. Die Person wurde benachrichtigt.",
  entsperrt: "Karte wieder gültig.",
  neu: "Neue Karte ausgestellt – die alte ist ab sofort ungültig. Bitte die neue Karte drucken.",
  besucher: "Besucherausweis ausgestellt. Link weitergeben oder drucken.",
  ausgestellt: "Karte ausgestellt.",
};

interface Row {
  user_id: string; name: string; member_number: string; role: string | null; is_owner: boolean;
  card_id: string | null; card_number: string | null; card_status: string | null; status_reason: string | null;
  issued_at: string | null; printed_at: string | null; last_scan: string | null;
}
interface Visitor {
  id: string; card_number: string; visitor_name: string; visitor_org: string | null; visitor_purpose: string | null;
  valid_from: string; valid_until: string; status: string; status_reason: string | null;
}

/** Jetzt (Berlin) als Feldwert für datetime-local – als Funktion, damit es beim Abruf bestimmt wird. */
function localNow(addHours = 0): string {
  const d = new Date(Date.now() + addHours * 3600_000);
  const parts = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(d);
  return parts.replace(" ", "T");
}
function nowMs(): number {
  return Date.now();
}

export default function BadgeAdminPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <BadgeAdmin searchParams={searchParams} />
    </Suspense>
  );
}

function CardActions({ cardId, status, printHref }: { cardId: string; status: string; printHref: string }) {
  return (
    <details className="badge-actions">
      <summary className="btn">Aktionen</summary>
      <div className="badge-actions__body">
        <Link href={printHref} className="btn">Drucken / Bild</Link>
        {status === "aktiv" ? (
          <ActionForm action={setCardStatus} submitLabel="Sperren" variant="danger">
            <input type="hidden" name="card_id" value={cardId} />
            <input type="hidden" name="status" value="gesperrt" />
            <Field label="Grund" name="reason" required minLength={3} maxLength={300} />
          </ActionForm>
        ) : (
          <ActionForm action={setCardStatus} submitLabel="Wieder freigeben" variant="secondary">
            <input type="hidden" name="card_id" value={cardId} />
            <input type="hidden" name="status" value="aktiv" />
          </ActionForm>
        )}
        <ActionForm action={reissueCard} submitLabel="Neu ausstellen" variant="secondary">
          <input type="hidden" name="card_id" value={cardId} />
          <label className="check"><input type="checkbox" name="confirm" value="1" required /> Alte Karte sofort ungültig machen</label>
        </ActionForm>
      </div>
    </details>
  );
}

async function BadgeAdmin({ searchParams }: { searchParams: Search }) {
  const user = await requireUser();
  if (!can(user, "badges.manage")) return <NoAccess permission="badges.manage" />;
  const { ok, karte } = await searchParams;
  const supabase = await createClient();
  const [{ data: rows, error }, { data: visitorRows }, design] = await Promise.all([
    supabase.rpc("badge_overview"),
    supabase.from("badge_cards").select("id, card_number, visitor_name, visitor_org, visitor_purpose, valid_from, valid_until, status, status_reason")
      .eq("kind", "besucher").neq("status", "ersetzt").order("valid_from", { ascending: false }).limit(100),
    loadBadgeDesign(supabase),
  ]);
  const members = (rows ?? []) as Row[];
  const visitors = (visitorRows ?? []) as Visitor[];
  const now = nowMs();
  const openVisitors = visitors.filter((v) => Date.parse(v.valid_until) > now - 7 * 86_400_000);
  const { data: codes } = openVisitors.length
    ? await supabase.rpc("badge_codes", { p_cards: openVisitors.map((v) => v.id), p_mark_printed: false })
    : { data: [] };
  const linkOf = new Map(((codes ?? []) as { id: string; link_code: string | null }[]).map((c) => [c.id, c.link_code]));
  const withoutCard = members.filter((m) => !m.card_id).length;
  const blocked = members.filter((m) => m.card_status === "gesperrt" || m.card_status === "verloren");

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/ausweis">Ausweis</Link></p>
          <h1 className="page-title">Ausweise verwalten</h1>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Link href="/ausweis/pruefen" className="btn btn--primary">Prüfen</Link>
          <Link href="/ausweis/protokoll" className="btn">Scanprotokoll</Link>
        </div>
      </header>

      {ok && NOTICES[ok] && <p role="status" className="notice notice--ok">{NOTICES[ok]}{ok === "neu" && karte && <> <Link href={`/ausweis/druck?k=${karte}`}>Jetzt drucken</Link></>}</p>}
      {blocked.length > 0 && <p className="notice notice--warn">{blocked.length} {blocked.length === 1 ? "Ausweis ist" : "Ausweise sind"} gesperrt oder verloren gemeldet: {blocked.map((b) => b.name).join(", ")}.</p>}

      <section className="card" aria-labelledby="h-mitglieder">
        <h2 id="h-mitglieder" className="card__title">Mitglieder ({members.length})</h2>
        <p className="muted" style={{ marginTop: 0, fontSize: 14 }}>
          Aktive Mitglieder bekommen ihre Karte automatisch, sobald sie den Ausweis öffnen{withoutCard ? ` – ${withoutCard} noch ohne Karte` : ""}.
          Zum Drucken Karten ankreuzen und „Ausgewählte drucken“ wählen.
        </p>
        {error && <p className="notice notice--error">Übersicht konnte nicht geladen werden: {error.message}</p>}
        <form id="druck-form" action="/ausweis/druck" method="get" />
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th scope="col"><span className="sr-only">Auswahl</span></th><th scope="col">Name</th><th scope="col">Karte</th><th scope="col">Status</th><th scope="col">Gedruckt</th><th scope="col">Letzter Scan</th><th scope="col"><span className="sr-only">Aktionen</span></th></tr>
            </thead>
            <tbody>
              {members.map((m) => {
                const st = m.card_status ? CARD_STATUS[m.card_status] : null;
                return (
                  <tr key={m.user_id}>
                    <td>{m.card_id && m.card_status === "aktiv" && <input type="checkbox" name="k" value={m.card_id} form="druck-form" aria-label={`${m.name} drucken`} />}</td>
                    <td><strong>{m.name}</strong><br /><span className="muted" style={{ fontSize: 12 }}>{m.member_number} · {m.role ?? "–"}</span></td>
                    <td>{m.card_number ?? "–"}</td>
                    <td>{st ? <span className={`chip chip--${st.tone}`} title={m.status_reason ?? undefined}>{st.label}</span> : <span className="muted">keine Karte</span>}</td>
                    <td>{m.printed_at ? dFmt.format(new Date(m.printed_at)) : "–"}</td>
                    <td>{m.last_scan ? dtFmt.format(new Date(m.last_scan)) : "–"}</td>
                    <td>
                      {m.card_id && m.card_status ? (
                        <CardActions cardId={m.card_id} status={m.card_status} printHref={`/ausweis/druck?k=${m.card_id}`} />
                      ) : (
                        <ActionForm action={issueCard} submitLabel="Karte ausstellen" variant="secondary" className="form">
                          <input type="hidden" name="user_id" value={m.user_id} />
                        </ActionForm>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <button type="submit" form="druck-form" className="btn btn--primary" style={{ marginTop: 12 }}>Ausgewählte drucken</button>
      </section>

      <section className="card" aria-labelledby="h-besucher" id="besucher">
        <h2 id="h-besucher" className="card__title">Besucherausweise</h2>
        <ActionForm action={createVisitor} submitLabel="Besucherausweis ausstellen">
          <div className="form__row">
            <Field label="Name" name="name" required minLength={2} maxLength={120} />
            <Field label="Firma / Schule (optional)" name="org" maxLength={120} />
            <Field label="Zweck (optional)" name="purpose" maxLength={200} placeholder="z. B. Lichtaufbau Schulkonzert" />
            <Field label="Gültig ab" name="valid_from" type="datetime-local" required defaultValue={localNow()} />
            <Field label="Gültig bis" name="valid_until" type="datetime-local" required defaultValue={localNow(10)} hint="Höchstens 31 Tage" />
          </div>
        </ActionForm>
        {openVisitors.length === 0 ? (
          <p className="muted">Keine aktuellen Besucherausweise.</p>
        ) : (
          <ul className="list" aria-label="Besucherausweise">
            {openVisitors.map((v) => {
              const expired = Date.parse(v.valid_until) < now;
              const st = expired ? { label: "Abgelaufen", tone: "neutral" } : CARD_STATUS[v.status];
              const link = linkOf.get(v.id);
              return (
                <li key={v.id} className="list__row" style={{ flexWrap: "wrap", alignItems: "flex-start" }}>
                  <div style={{ display: "grid", gap: 4, minWidth: 0 }}>
                    <strong>{v.visitor_name}{v.visitor_org ? ` · ${v.visitor_org}` : ""}</strong>
                    <span className="muted" style={{ fontSize: 13 }}>{v.card_number} · {dtFmt.format(new Date(v.valid_from))} – {dtFmt.format(new Date(v.valid_until))}{v.visitor_purpose ? ` · ${v.visitor_purpose}` : ""}</span>
                    <span><span className={`chip chip--${st.tone}`}>{st.label}</span></span>
                    {link && !expired && v.status === "aktiv" && <CopyLink path={visitorPath(link)} />}
                  </div>
                  {!expired && <CardActions cardId={v.id} status={v.status} printHref={`/ausweis/druck?k=${v.id}`} />}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="card" aria-labelledby="h-design">
        <h2 id="h-design" className="card__title">Ausweis-Design</h2>
        <ActionForm action={saveDesign} submitLabel="Design speichern">
          <div className="form__row">
            <Field label="Titel" name="title" required maxLength={40} defaultValue={design.title} />
            <Field label="Untertitel (z. B. Schulname)" name="subtitle" maxLength={60} defaultValue={design.subtitle} />
          </div>
          <fieldset className="fieldset">
            <legend>Farbe je Rolle</legend>
            <div className="color-grid">
              {ROLE_COLOR_KEYS.map((k) => (
                <label key={k} className="color-pick">
                  <input type="color" name={`color_${k}`} defaultValue={design.colors[k]} />
                  <span>{ROLE_COLOR_LABEL[k]}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="field">
            <label htmlFor="logo">Logo (PNG, JPG oder WebP, höchstens 1 MB)</label>
            <input id="logo" name="logo" type="file" accept="image/png,image/jpeg,image/webp" />
          </div>
          {design.logoUrl && (
            <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- öffentliches Logo */}
              <img src={design.logoUrl} alt="Aktuelles Logo" style={{ height: 40, borderRadius: 6, background: "#fff", padding: 4 }} />
              <label className="check"><input type="checkbox" name="remove_logo" value="1" /> Logo entfernen</label>
            </div>
          )}
        </ActionForm>
      </section>
    </>
  );
}
