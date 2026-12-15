import Link from "next/link";
import { Icon } from "@/components/Icon";
import { avatarUrl } from "@/lib/avatar";
import { CARD_STATUS, SCAN_METHOD } from "@/lib/badge";

const dFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "Europe/Berlin" });
const dtFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" });

export interface CheckResult {
  valid: boolean;
  reason: string;
  method?: string;
  card_number?: string;
  card_status?: string;
  kind?: "mitglied" | "besucher";
  name?: string;
  role?: string | null;
  class?: string | null;
  member_number?: string | null;
  is_owner?: boolean;
  valid_until?: string | null;
  valid_from?: string | null;
  area?: string | null;
  avatar_path?: string | null;
  last_scan?: string | null;
  visitor_org?: string | null;
  visitor_purpose?: string | null;
  email?: string | null;
  phone?: string | null;
  permissions?: string[];
}

/** Ergebnis einer Ausweisprüfung (App-Code, gedruckte Karte, Besucher-Link oder manuelle Nummer). */
export async function CheckResultView({ r }: { r: CheckResult }) {
  const photo = await avatarUrl(r.avatar_path);
  const visitor = r.kind === "besucher";
  const weak = r.method === "manuell" || r.method === "karte";
  return (
    <>
      <section className={`check-result ${r.valid ? "check-result--ok" : "check-result--bad"}`} role="status" aria-live="assertive">
        <Icon name={r.valid ? "check" : "x"} size={44} strokeWidth={2.6} />
        <div>
          <p className="check-result__title">{r.valid ? (visitor ? "Besucherausweis gültig" : "Ausweis gültig") : "Ausweis ungültig"}</p>
          {!r.valid && <p style={{ margin: 0 }}>{r.reason}</p>}
          {r.method && <p style={{ margin: "4px 0 0", fontSize: 13, opacity: 0.85 }}>Geprüft über: {SCAN_METHOD[r.method] ?? r.method}{r.card_number ? ` · Karte ${r.card_number}` : ""}</p>}
        </div>
      </section>

      {r.valid && weak && (
        <p className="notice notice--warn">
          {r.method === "manuell" ? "Manuelle Eingabe" : "Gedruckte Karte"}: Die Nummer allein beweist nicht, dass die Person die Karte besitzt.
          Bitte Foto und Namen genau vergleichen{visitor ? " oder einen Ausweis zeigen lassen" : ""}.
        </p>
      )}

      {r.name !== undefined && (
        <section className="card" aria-label="Ausweisdaten">
          <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
            {photo ? (
              // eslint-disable-next-line @next/next/no-img-element -- signierte, kurzlebige Storage-URL
              <img src={photo} alt={`Profilfoto von ${r.name}`} className="badge-card__photo" style={{ width: 120, height: 150 }} />
            ) : (
              <div className="badge-card__photo badge-card__photo--empty" style={{ width: 120, height: 150 }}>{visitor ? "Besucher" : "kein Foto"}</div>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <span style={{ fontFamily: "var(--font-display)", fontSize: 24, fontWeight: 700 }}>{r.name}</span>
              <span className="text-soft">
                {visitor ? [r.visitor_org, r.visitor_purpose].filter(Boolean).join(" · ") || "Besucher" : [r.role, r.class ? `Klasse ${r.class}` : null, r.area].filter(Boolean).join(" · ")}
              </span>
              {r.member_number && <span className="muted">Mitgliedsnummer {r.member_number}</span>}
              {r.card_status && r.card_status !== "aktiv" && <span className={`chip chip--${CARD_STATUS[r.card_status]?.tone ?? "neutral"}`} style={{ alignSelf: "flex-start" }}>{CARD_STATUS[r.card_status]?.label}</span>}
            </div>
          </div>
          <dl className="dl">
            {visitor ? (
              <div><dt>Gültig</dt><dd>{r.valid_from && r.valid_until ? `${dtFmt.format(new Date(r.valid_from))} – ${dtFmt.format(new Date(r.valid_until))}` : "–"}</dd></div>
            ) : (
              <div><dt>Gültig bis</dt><dd>{r.is_owner ? "dauerhaft" : r.valid_until ? dFmt.format(new Date(r.valid_until)) : "ohne Ablauf"}</dd></div>
            )}
            <div><dt>Letzter gültiger Scan davor</dt><dd>{r.last_scan ? dtFmt.format(new Date(r.last_scan)) : "–"}</dd></div>
            {!visitor && <div><dt>Kontakt</dt><dd>{[r.email, r.phone].filter(Boolean).join(" · ") || "–"}</dd></div>}
          </dl>
          {!visitor && (r.permissions?.length ?? 0) > 0 && (
            <details>
              <summary>Berechtigungen ({r.permissions!.length})</summary>
              <ul style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 14 }}>{r.permissions!.map((p) => <li key={p}>{p}</li>)}</ul>
            </details>
          )}
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>Bitte das Foto mit der Person vergleichen.</p>
        </section>
      )}

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <Link href="/ausweis/pruefen" className="btn btn--primary">Nächsten Ausweis prüfen</Link>
        <Link href="/ausweis/protokoll" className="btn">Scanprotokoll</Link>
      </div>
    </>
  );
}
