import type { Metadata } from "next";
import Link from "next/link";
import { FileAttachments } from "@/components/files/FileAttachments";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { Field, SelectField } from "@/components/form/Field";
import { ConditionBadge } from "@/components/inventory/ConditionBadge";
import { CustomFields } from "@/components/custom/CustomFields";
import { NfcWriter } from "@/components/inventory/NfcWriter";
import { can, requireUser } from "@/lib/auth";
import { CONDITIONS, NOT_LOANABLE, conditionLabel, formatEuro, tagPath } from "@/lib/inventory";
import { loadMasterData } from "@/lib/inventory-data";
import { requestOrigin } from "@/lib/origin";
import { qrSvg } from "@/lib/qr";
import { createClient } from "@/lib/supabase/server";
import { fullName } from "@/lib/types";
import { archiveItem, cancelReservation, changeCondition, loanItem, moveItem, removePhoto, reserveItem, returnLoan } from "../actions";

export const metadata: Metadata = { title: "Gerät" };

const dFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "Europe/Berlin" });
const dtFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" });
const d = (s: string | null) => (s ? dFmt.format(new Date(s)) : "–");

/** Heute 00:00 (UTC-Datum) – als Funktion, damit der Zeitpunkt beim Abruf bestimmt wird. */
function todayStart(): number {
  return Date.parse(new Date().toISOString().slice(0, 10));
}

type Search = Promise<{ ok?: string }>;

const NOTICES: Record<string, string> = {
  ausgeliehen: "Ausleihe gespeichert.",
  zurueckgegeben: "Rückgabe gespeichert.",
  storniert: "Reservierung storniert.",
  archiviert: "Gerät archiviert.",
  wiederhergestellt: "Gerät wiederhergestellt.",
};

export default function ItemPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Item params={params} searchParams={searchParams} />
    </Suspense>
  );
}

/** Zeitraum aus Postgres-tstzrange-Text: ["2027-01-10 13:00:00+00","2027-01-10 21:00:00+00") */
function parseRange(r: string): [Date, Date] | null {
  const m = r.match(/^[[(]"?([^",]+)"?,"?([^")\]]+)"?[)\]]$/);
  if (!m) return null;
  return [new Date(m[1].replace(" ", "T")), new Date(m[2].replace(" ", "T"))];
}

const HISTORY: Record<string, (data: Record<string, unknown>, ctx: { loc: (id: unknown) => string }) => string> = {
  created: () => "Gerät angelegt",
  updated: () => "Daten bearbeitet",
  photo: (x) => (x.photo ? "Foto hinzugefügt" : "Foto entfernt"),
  moved: (x, c) => `Verschoben: ${c.loc(x.von)} → ${c.loc(x.nach)}`,
  condition: (x) => `Zustand: ${conditionLabel(String(x.von))} → ${conditionLabel(String(x.nach))}${x.notiz ? ` (${x.notiz})` : ""}`,
  custom_fields: () => "Zusatzfelder geändert",
  loan: (x) => `Ausgeliehen (${x.menge} Stück)${x.bis ? ` bis ${d(String(x.bis))}` : ""}`,
  return: (x) => `Zurückgegeben${x.zustand ? `, Zustand: ${conditionLabel(String(x.zustand))}` : ""}${x.notiz ? ` (${x.notiz})` : ""}`,
  reservation: (x) => `Reserviert: ${x.zweck} (${dtFmt.format(new Date(String(x.von)))} – ${dtFmt.format(new Date(String(x.bis)))})`,
  reservation_cancelled: () => "Reservierung storniert",
  archived: () => "Archiviert",
  restored: () => "Wiederhergestellt",
};

async function Item({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  const user = await requireUser();
  if (!can(user, "inventory.view")) return <NoAccess permission="inventory.view" />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const notice = NOTICES[(await searchParams).ok ?? ""];

  const supabase = await createClient();
  const { data: item } = await supabase.from("items").select("*").eq("id", id).maybeSingle();
  if (!item) notFound();
  const edit = can(user, "inventory.edit");

  const [{ categories, locations }, { data: loans }, { data: reservations }, { data: history }, { data: members }, { data: available }, origin] = await Promise.all([
    loadMasterData(),
    supabase.from("loans").select("*").eq("item_id", id).order("loaned_at", { ascending: false }).limit(30),
    supabase.from("reservations").select("*").eq("item_id", id).is("cancelled_at", null).order("created_at", { ascending: false }).limit(50),
    supabase.from("item_history").select("*").eq("item_id", id).order("occurred_at", { ascending: false }).limit(50),
    edit ? supabase.rpc("member_choices") : Promise.resolve({ data: [] }),
    supabase.rpc("item_available", { p_id: id }),
    requestOrigin(),
  ]);

  const ids = [...new Set([...(loans ?? []).map((l) => l.borrower_id), ...(history ?? []).map((h) => h.actor_id)].filter(Boolean))] as string[];
  const { data: people } = ids.length ? await supabase.from("profiles").select("id, first_name, last_name, email").in("id", ids) : { data: [] };
  const memberName = new Map<string, string>((members as { id: string; name: string }[] | null ?? []).map((m) => [m.id, m.name]));
  const nameOf = (pid: string | null) => (pid ? (people ?? []).find((p) => p.id === pid) : undefined);
  const personName = (pid: string | null) => {
    const p = nameOf(pid);
    return p ? fullName(p) : pid ? memberName.get(pid) ?? "Mitglied" : "–";
  };

  const locPath = new Map(locations.map((l) => [l.id, l.path]));
  const loc = (x: unknown) => (typeof x === "string" && locPath.get(x)) || "kein Ort";
  const category = categories.find((c) => c.id === item.category_id)?.name;
  const tagUrl = `${origin}${tagPath(item.tag_code)}`;
  const qr = await qrSvg(tagUrl, 180);
  const openLoans = (loans ?? []).filter((l) => !l.returned_at);
  const pastLoans = (loans ?? []).filter((l) => l.returned_at);
  const upcoming = (reservations ?? [])
    .map((r) => ({ ...r, range: parseRange(r.period) }))
    .filter((r): r is typeof r & { range: [Date, Date] } => r.range !== null && r.range[1].getTime() >= todayStart())
    .sort((a, b) => a.range[0].getTime() - b.range[0].getTime());
  const loanable = !item.archived_at && !NOT_LOANABLE.includes(item.condition);

  let photoUrl: string | null = null;
  if (item.photo_path) {
    const { data } = await supabase.storage.from("inventory-photos").createSignedUrl(item.photo_path, 3600);
    photoUrl = data?.signedUrl ?? null;
  }

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/inventar">Inventar</Link> / {item.inventory_number}</p>
          <h1 className="page-title">{item.name}</h1>
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          {item.archived_at && <span className="chip chip--neutral">Archiviert</span>}
          <ConditionBadge condition={item.condition} />
          {edit && <Link href={`/inventar/${item.id}/bearbeiten`} className="btn">Bearbeiten</Link>}
        </div>
      </header>

      {notice && <p role="status" className="notice notice--ok">{notice}</p>}

      <div className="grid">
        <section className="card" aria-labelledby="h-daten">
          <h2 id="h-daten" className="card__title">Gerätedaten</h2>
          {photoUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- signierte, kurzlebige Storage-URL
            <img src={photoUrl} alt={`Foto: ${item.name}`} style={{ width: "100%", maxHeight: 280, objectFit: "contain", borderRadius: 12, background: "var(--surface-sunken)" }} />
          )}
          <dl className="dl">
            <div><dt>Kategorie</dt><dd>{category ?? "–"}</dd></div>
            <div><dt>Lagerort</dt><dd>{loc(item.location_id)}</dd></div>
            <div><dt>Hersteller</dt><dd>{item.manufacturer ?? "–"}</dd></div>
            <div><dt>Modell</dt><dd>{item.model ?? "–"}</dd></div>
            <div><dt>Seriennummer</dt><dd>{item.serial_number ?? "–"}</dd></div>
            <div><dt>Bestand / verfügbar</dt><dd>{item.quantity} / {String(available ?? "–")}{item.min_stock !== null ? ` (min. ${item.min_stock})` : ""}</dd></div>
            <div><dt>Kaufdatum</dt><dd>{d(item.purchase_date)}</dd></div>
            <div><dt>Kaufpreis</dt><dd>{formatEuro(item.purchase_price)}</dd></div>
            <div><dt>Aktueller Wert</dt><dd>{formatEuro(item.current_value)}</dd></div>
            <div><dt>Garantie bis</dt><dd>{d(item.warranty_until)}</dd></div>
          </dl>
          {item.min_stock !== null && item.quantity < item.min_stock && (
            <p className="notice notice--error">Unter Mindestbestand: {item.quantity} von mindestens {item.min_stock}.</p>
          )}
          {item.warranty_note && <p className="text-soft" style={{ margin: 0, fontSize: 14 }}>Garantie: {item.warranty_note}</p>}
          {item.description && <p className="text-soft" style={{ margin: 0, fontSize: 14, lineHeight: 1.5, whiteSpace: "pre-line" }}>{item.description}</p>}
          {item.manual_url && <a href={item.manual_url} target="_blank" rel="noopener noreferrer">Bedienungsanleitung öffnen</a>}
          {edit && photoUrl && (
            <ActionForm action={removePhoto} submitLabel="Foto entfernen" variant="secondary">
              <input type="hidden" name="item_id" value={item.id} />
            </ActionForm>
          )}
        </section>

        <CustomFields entity="item" id={item.id} values={item.custom} canEdit={edit} />

        <section className="card" aria-labelledby="h-qr">
          <h2 id="h-qr" className="card__title">QR-Code und NFC</h2>
          <div role="img" aria-label={`QR-Code für ${item.name}`} style={{ width: 196, background: "#fff", borderRadius: 12, padding: 8 }} dangerouslySetInnerHTML={{ __html: qr }} />
          <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
            Der Code enthält nur eine zufällige Kennung – keine Gerätedaten. Beim Scannen öffnet sich dieses Gerät, sofern man angemeldet ist und das Recht dazu hat.
          </p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <Link className="btn" href={`/inventar/etiketten?ids=${item.id}`}>Etikett drucken</Link>
          </div>
          {edit && <NfcWriter url={tagUrl} />}
        </section>
      </div>

      {edit && (
        <div className="grid">
          <section className="card" aria-labelledby="h-ausleihen">
            <h2 id="h-ausleihen" className="card__title">Ausleihen</h2>
            {!loanable ? (
              <p className="notice notice--info">
                {item.archived_at ? "Archivierte Geräte können nicht ausgeliehen werden." : `Im Zustand „${conditionLabel(item.condition)}“ kann das Gerät nicht ausgeliehen werden.`}
              </p>
            ) : Number(available) < 1 ? (
              <p className="notice notice--info">Derzeit ist nichts verfügbar – alles ist ausgeliehen.</p>
            ) : (
              <ActionForm action={loanItem} submitLabel="Ausleihe speichern">
                <input type="hidden" name="item_id" value={item.id} />
                <SelectField label="An Mitglied" name="borrower_id" defaultValue="">
                  <option value="">– bitte wählen oder unten eintragen –</option>
                  {((members ?? []) as { id: string; name: string }[]).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </SelectField>
                <Field label="Oder Name (z. B. Lehrkraft, extern)" name="borrower_name" maxLength={120} />
                <div className="form__row">
                  {item.quantity > 1 && <Field label="Menge" name="quantity" type="number" min={1} max={Number(available)} defaultValue="1" />}
                  <Field label="Rückgabe bis (optional)" name="due_at" type="date" />
                </div>
                <Field label="Notiz (optional)" name="note" maxLength={300} />
              </ActionForm>
            )}
          </section>

          <section className="card" aria-labelledby="h-reservieren">
            <h2 id="h-reservieren" className="card__title">Reservieren</h2>
            {item.archived_at ? (
              <p className="notice notice--info">Archivierte Geräte können nicht reserviert werden.</p>
            ) : (
              <ActionForm action={reserveItem} submitLabel="Reservieren">
                <input type="hidden" name="item_id" value={item.id} />
                <div className="form__row">
                  <Field label="Von" name="from" type="datetime-local" required />
                  <Field label="Bis" name="to" type="datetime-local" required />
                </div>
                <div className="form__row">
                  <Field label="Zweck" name="purpose" required maxLength={200} hint="Zum Beispiel der Name der Veranstaltung" />
                  {item.quantity > 1 && <Field label="Menge" name="quantity" type="number" min={1} max={item.quantity} defaultValue="1" />}
                </div>
                <p className="muted" style={{ margin: 0, fontSize: 12 }}>Überschneidungen werden automatisch erkannt und abgelehnt.</p>
              </ActionForm>
            )}
          </section>

          <section className="card" aria-labelledby="h-zustand">
            <h2 id="h-zustand" className="card__title">Zustand und Lagerort</h2>
            <ActionForm action={changeCondition} submitLabel="Zustand speichern" variant="secondary">
              <input type="hidden" name="item_id" value={item.id} />
              <div className="form__row">
                <SelectField label="Zustand" name="condition" defaultValue={item.condition}>
                  {CONDITIONS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                </SelectField>
                <Field label="Notiz (optional)" name="note" maxLength={300} hint="z. B. was kaputt ist" />
              </div>
            </ActionForm>
            <ActionForm action={moveItem} submitLabel="Verschieben" variant="secondary">
              <input type="hidden" name="item_id" value={item.id} />
              <SelectField label="Neuer Lagerort" name="location_id" defaultValue={item.location_id ?? ""}>
                <option value="">Kein fester Ort</option>
                {locations.map((l) => <option key={l.id} value={l.id}>{l.path}</option>)}
              </SelectField>
            </ActionForm>
            <ActionForm action={archiveItem} submitLabel={item.archived_at ? "Wiederherstellen" : "Archivieren"} variant={item.archived_at ? "secondary" : "danger"}>
              <input type="hidden" name="item_id" value={item.id} />
              <input type="hidden" name="archive" value={item.archived_at ? "0" : "1"} />
            </ActionForm>
          </section>
        </div>
      )}

      <div className="grid">
        <section className="card" aria-labelledby="h-ausleihen-liste">
          <h2 id="h-ausleihen-liste" className="card__title">Ausleihen</h2>
          {openLoans.length === 0 && pastLoans.length === 0 && <p className="muted" style={{ margin: 0 }}>Noch keine Ausleihen.</p>}
          <ul className="list">
            {openLoans.map((l) => {
              const overdue = Boolean(l.due_at && Date.parse(l.due_at) < todayStart());
              return (
                <li key={l.id} className="list__row" style={{ flexWrap: "wrap" }}>
                  <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                    <strong>{l.borrower_id ? personName(l.borrower_id) : l.borrower_name}</strong>
                    <span className="muted" style={{ fontSize: 12 }}>
                      {l.quantity} Stück · seit {d(l.loaned_at)}{l.due_at ? ` · bis ${d(l.due_at)}` : ""}
                    </span>
                  </span>
                  <span style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <span className={`chip ${overdue ? "chip--error" : "chip--info"}`}>{overdue ? "Überfällig" : "Ausgeliehen"}</span>
                    {edit && (
                      <ActionForm action={returnLoan} submitLabel="Zurückgeben" pendingLabel="…" variant="secondary">
                        <input type="hidden" name="loan_id" value={l.id} />
                        <input type="hidden" name="item_id" value={item.id} />
                        <SelectField label="Zustand bei Rückgabe" name="condition" defaultValue="">
                          <option value="">unverändert</option>
                          {CONDITIONS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                        </SelectField>
                      </ActionForm>
                    )}
                  </span>
                </li>
              );
            })}
            {pastLoans.slice(0, 10).map((l) => (
              <li key={l.id} className="list__row">
                <span className="text-soft" style={{ fontSize: 14 }}>{l.borrower_id ? personName(l.borrower_id) : l.borrower_name}</span>
                <span className="muted" style={{ fontSize: 12 }}>{d(l.loaned_at)} – {d(l.returned_at)}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="card" aria-labelledby="h-reservierungen">
          <h2 id="h-reservierungen" className="card__title">Reservierungen</h2>
          {upcoming.length === 0 && <p className="muted" style={{ margin: 0 }}>Keine anstehenden Reservierungen.</p>}
          <ul className="list">
            {upcoming.map((r) => (
              <li key={r.id} className="list__row" style={{ flexWrap: "wrap" }}>
                <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <strong>{r.purpose}</strong>
                  <span className="muted" style={{ fontSize: 12 }}>{dtFmt.format(r.range[0])} – {dtFmt.format(r.range[1])}{r.quantity > 1 ? ` · ${r.quantity} Stück` : ""}</span>
                </span>
                {edit && (
                  <ActionForm action={cancelReservation} submitLabel="Stornieren" pendingLabel="…" variant="danger">
                    <input type="hidden" name="reservation_id" value={r.id} />
                    <input type="hidden" name="item_id" value={item.id} />
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>

      <Suspense fallback={null}>
        <FileAttachments kind="item" id={item.id} user={user} title="Dateien (Anleitung, Datenblatt, Fotos)" />
      </Suspense>

      <section className="card" aria-labelledby="h-verlauf">
        <h2 id="h-verlauf" className="card__title">Verlauf</h2>
        <ul className="list">
          {(history ?? []).map((h) => (
            <li key={h.id} className="list__row" style={{ flexWrap: "wrap" }}>
              <span style={{ fontSize: 14 }}>{(HISTORY[h.kind] ?? (() => h.kind))(h.data as Record<string, unknown>, { loc })}</span>
              <span className="muted" style={{ fontSize: 12 }}>{dtFmt.format(new Date(h.occurred_at))} · {personName(h.actor_id)}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
