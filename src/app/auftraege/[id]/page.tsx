import type { Metadata } from "next";
import Link from "next/link";
import { FileAttachments } from "@/components/files/FileAttachments";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { PrintButton } from "@/components/PrintButton";
import { ActionForm } from "@/components/form/ActionForm";
import { Field, SelectField } from "@/components/form/Field";
import { ConditionBadge } from "@/components/inventory/ConditionBadge";
import { PriorityChip, StatusChip } from "@/components/orders/Badges";
import { CustomFields, CustomStatusForm } from "@/components/custom/CustomFields";
import { can, requireUser } from "@/lib/auth";
import { CLOSED_STATUS, ORDER_FLOW, ORDER_STATUS, TONE_CLASS, nextStatus, statusLabel } from "@/lib/orders";
import { taskStatusLabel, taskStatusTone } from "@/lib/tasks";
import { openChatFor } from "@/app/chat/actions";
import { setEventPublic } from "@/app/kalender/actions";
import { createClient } from "@/lib/supabase/server";
import { fullName } from "@/lib/types";
import {
  addChecklistItem, addMember, duplicateOrder, releaseItem, removeChecklistItem, removeMember,
  packFromTemplate, packMark, reserveItem, saveReport, setStatus, toggleChecklistItem,
} from "../actions";
import { checklistFromTemplate, templateFromOrder } from "@/app/vorlagen/actions";

export const metadata: Metadata = { title: "Auftrag" };

const dtFmt = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const tFmt = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const hFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" });

const NOTICES: Record<string, string> = {
  angelegt: "Auftrag angelegt und in den Kalender eingetragen.",
  gespeichert: "Änderungen gespeichert. Kalender und Reservierungen wurden angepasst.",
  status: "Status geändert.",
  team: "Teammitglied entfernt.",
  freigegeben: "Reservierung aufgehoben.",
  kopiert: "Auftrag dupliziert. Bitte Zeiten prüfen und anpassen.",
  vorlage: "Auftrag aus der Vorlage angelegt: Checkliste und Geräte übernommen, im Kalender eingetragen.",
};

const HISTORY: Record<string, (d: Record<string, unknown>) => string> = {
  created: (d) => (d.kopie_von ? `Angelegt als Kopie von ${d.kopie_von}` : "Auftrag angelegt"),
  updated: (d) => (d.zeit_geaendert ? "Daten und Zeiten geändert" : "Daten geändert"),
  status: (d) => `Status: ${statusLabel(String(d.von))} → ${statusLabel(String(d.nach))}`,
  custom_fields: () => "Zusatzfelder geändert",
  custom_status: (d) => (d.status ? `Eigener Status: ${String(d.status)}` : "Eigener Status entfernt"),
  member_added: (d) => `Teammitglied hinzugefügt${d.aufgabe ? ` (${d.aufgabe})` : ""}`,
  member_removed: () => "Teammitglied entfernt",
  item_reserved: (d) => `Gerät reserviert: ${d.geraet}${Number(d.menge) > 1 ? ` (${d.menge})` : ""}`,
  item_released: (d) => `Reservierung aufgehoben: ${d.geraet}`,
  packliste: (d) => `Packliste: ${d.geraet} ${d.schritt === "gepackt" ? "eingepackt" : "zurückgebracht"}${d.erledigt ? "" : " zurückgenommen"}`,
  packliste_fehlt: (d) => `Nach Abschluss fehlen ${d.anzahl} Gerät(e): ${d.geraete}`,
  checklist_added: (d) => `Checkliste: „${d.punkt}“ hinzugefügt`,
  checklist_done: (d) => `Checkliste: „${d.punkt}“ erledigt`,
  checklist_reopened: (d) => `Checkliste: „${d.punkt}“ wieder offen`,
  checklist_removed: (d) => `Checkliste: „${d.punkt}“ entfernt`,
  report: () => "Abschlussbericht gespeichert",
  from_template: (d) => `Aus Vorlage „${d.vorlage}“ (Version ${d.version}) angelegt`,
};

type Search = Promise<{ ok?: string; h?: string }>;

export default function OrderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Order params={params} searchParams={searchParams} />
    </Suspense>
  );
}

function timeRange(start: string, end: string): string {
  const s = new Date(start);
  const e = new Date(end);
  return s.toDateString() === e.toDateString() || e.getTime() - s.getTime() < 86_400_000
    ? `${dtFmt.format(s)} – ${tFmt.format(e)}`
    : `${dtFmt.format(s)} – ${dtFmt.format(e)}`;
}

async function Order({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  const user = await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const sp = await searchParams;
  const notice = NOTICES[sp.ok ?? ""];
  const hint = sp.ok === "vorlage" && sp.h ? sp.h.slice(0, 600) : "";

  const supabase = await createClient();
  const { data: order } = await supabase.from("orders").select("*, type:order_types(name)").eq("id", id).maybeSingle();
  if (!order) return can(user, "orders.view") ? notFound() : <NoAccess permission="orders.view" />;

  const edit = can(user, "orders.edit");
  const [{ data: members }, { data: checklist }, { data: reservations }, { data: history }, { data: conflicts }, { data: memberChoices }, { data: items }] = await Promise.all([
    supabase.from("order_members").select("user_id, task, hours").eq("order_id", id),
    supabase.from("order_checklist").select("*").eq("order_id", id).order("sort"),
    supabase.from("reservations").select("id, quantity, packed_at, packed_by, returned_at, returned_by, item:items(id, name, inventory_number, condition)").eq("order_id", id).is("cancelled_at", null),
    supabase.from("order_history").select("*").eq("order_id", id).order("occurred_at", { ascending: false }).limit(60),
    supabase.rpc("order_conflicts", { p_order: id }),
    supabase.rpc("active_members"),
    edit && can(user, "inventory.view")
      ? supabase.from("items").select("id, name, inventory_number, quantity").is("archived_at", null).order("name").limit(1000)
      : Promise.resolve({ data: [] as { id: string; name: string; inventory_number: string; quantity: number }[] }),
  ]);

  const { data: tplRows } = can(user, "templates.use")
    ? await supabase.from("templates").select("id, title, content, type:template_types!inner(kind)")
        .in("type.kind", ["checkliste", "dokument"]).eq("status", "freigegeben").is("archived_at", null).order("title").limit(100)
    : { data: [] };
  const checklistTemplates = ((tplRows ?? []) as unknown as { id: string; title: string; content: { checklist?: string[] } }[])
    .map((t) => ({ id: t.id, title: t.title, count: t.content?.checklist?.length ?? 0 }))
    .filter((t) => t.count > 0);

  const { data: mainEvent } = can(user, "calendar.edit")
    ? await supabase.from("events").select("id, is_public").eq("order_id", id).eq("kind", "auftrag").maybeSingle()
    : { data: null };
  const { data: orderTplRows } = edit && !CLOSED_STATUS.includes(order.status) && can(user, "templates.use")
    ? await supabase.from("templates").select("id, title, content, type:template_types!inner(kind)")
        .eq("type.kind", "auftrag").eq("status", "freigegeben").is("archived_at", null).order("title").limit(100)
    : { data: [] };
  const packTemplates = ((orderTplRows ?? []) as unknown as { id: string; title: string; content: { items?: unknown[] } }[])
    .map((t) => ({ id: t.id, title: t.title, count: t.content?.items?.length ?? 0 }))
    .filter((t) => t.count > 0);
  const resList = (reservations ?? []) as unknown as { id: string; quantity: number; packed_at: string | null; packed_by: string | null; returned_at: string | null; returned_by: string | null; item: { id: string; name: string; inventory_number: string; condition: string } }[];
  const packedCount = resList.filter((r) => r.packed_at).length;
  const returnedCount = resList.filter((r) => r.returned_at).length;

  const ids = [...new Set([order.lead_id, ...resList.flatMap((r) => [r.packed_by, r.returned_by]), ...(members ?? []).map((m) => m.user_id), ...(history ?? []).map((h) => h.actor_id), ...(checklist ?? []).map((c) => c.done_by)].filter(Boolean))] as string[];
  const choiceName = new Map(((memberChoices ?? []) as { id: string; name: string }[]).map((m) => [m.id, m.name]));
  const { data: people } = ids.length && can(user, "users.view") ? await supabase.from("profiles").select("id, first_name, last_name, email").in("id", ids) : { data: [] };
  const nameOf = (uid: string | null) => {
    if (!uid) return "–";
    const p = (people ?? []).find((x) => x.id === uid);
    return p ? fullName(p) : choiceName.get(uid) ?? (uid === user.id ? fullName(user.profile) : "Mitglied");
  };

  const closed = CLOSED_STATUS.includes(order.status);
  const next = nextStatus(order.status);
  const flowIndex = ORDER_FLOW.indexOf(order.status);
  const conflictList = (conflicts ?? []) as { art: string; text: string; auftrag?: string; geraet?: string }[];
  const done = (checklist ?? []).filter((c) => c.done).length;
  const total = (checklist ?? []).length;
  const teamIds = new Set((members ?? []).map((m) => m.user_id));
  const isMember = order.lead_id === user.id || teamIds.has(user.id);
  const canTick = edit || isMember;

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/auftraege">Aufträge</Link> / {order.order_number}{order.type?.name ? ` · ${order.type.name}` : ""}</p>
          <h1 className="page-title">{order.title}</h1>
        </div>
        <div className="no-print" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <StatusChip status={order.status} customId={order.custom_status_id} />
          <PriorityChip priority={order.priority} />
          {edit && <Link href={`/auftraege/${order.id}/bearbeiten`} className="btn">Bearbeiten</Link>}
          <PrintButton label="PDF / Drucken" />
          {mainEvent && order.status !== "abgebrochen" && (
            <ActionForm action={setEventPublic} submitLabel={mainEvent.is_public ? "Nicht mehr öffentlich" : "Im öffentlichen Kalender zeigen"} pendingLabel="…" variant="secondary" className="form no-print">
              <input type="hidden" name="event_id" value={mainEvent.id} />
              <input type="hidden" name="public" value={mainEvent.is_public ? "0" : "1"} />
              <input type="hidden" name="back" value={`/auftraege/${order.id}`} />
            </ActionForm>
          )}
          {can(user, "chat.use") && (edit || order.lead_id === user.id || (members ?? []).some((m) => m.user_id === user.id)) && (
            <ActionForm action={openChatFor} submitLabel="Auftragschat" pendingLabel="…" variant="secondary" className="form no-print">
              <input type="hidden" name="kind" value="auftrag" />
              <input type="hidden" name="ref" value={order.id} />
            </ActionForm>
          )}
        </div>
      </header>

      {notice && <p role="status" className="notice notice--ok">{notice}</p>}
      {hint && <p className="notice notice--warn">Nicht reserviert: {hint}</p>}

      <ol aria-label="Auftragsablauf" className="stepper">
        {ORDER_FLOW.map((s, i) => (
          <li key={s} aria-current={s === order.status ? "step" : undefined} className={s === order.status ? "is-current" : flowIndex > i ? "is-done" : ""}>
            {statusLabel(s)}
          </li>
        ))}
      </ol>
      {(order.status === "pausiert" || order.status === "abgebrochen") && (
        <p className={`notice ${order.status === "abgebrochen" ? "notice--error" : "notice--info"}`}>
          Dieser Auftrag ist {statusLabel(order.status).toLowerCase()}.{order.status === "abgebrochen" ? " Reservierungen wurden freigegeben, Kalendertermine sind als abgesagt markiert." : ""}
        </p>
      )}

      {edit && (
        <div className="no-print" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
          {next && (
            <ActionForm action={setStatus} submitLabel={`Weiter: ${statusLabel(next)}`}>
              <input type="hidden" name="order_id" value={order.id} />
              <input type="hidden" name="status" value={next} />
            </ActionForm>
          )}
          <ActionForm action={setStatus} submitLabel="Status setzen" variant="secondary" className="form form--inline">
            <input type="hidden" name="order_id" value={order.id} />
            <SelectField label="Status direkt wählen" name="status" defaultValue={order.status}>
              {ORDER_STATUS.map((s) => <option key={s.key} value={s.key}>{statusLabel(s.key)}</option>)}
            </SelectField>
          </ActionForm>
          <CustomStatusForm entity="order" id={order.id} current={order.custom_status_id ?? null} canEdit={edit} />
          {can(user, "orders.create") && (
            <ActionForm action={duplicateOrder} submitLabel="Duplizieren" variant="secondary">
              <input type="hidden" name="order_id" value={order.id} />
            </ActionForm>
          )}
        </div>
      )}

      <CustomFields entity="order" id={order.id} values={order.custom} canEdit={edit || order.lead_id === user.id} />

      {conflictList.length > 0 && !closed && (
        <section className="card" aria-labelledby="h-konflikte" style={{ borderColor: "var(--warn-fg)" }}>
          <h2 id="h-konflikte" className="card__title">Konflikte ({conflictList.length})</h2>
          <ul className="list">
            {conflictList.map((c, i) => (
              <li key={i} className="list__row" style={{ justifyContent: "flex-start" }}>
                <span className="chip chip--warn">{c.art === "person" ? "Person" : c.art === "ort" ? "Ort" : "Gerät"}</span>
                <span style={{ fontSize: 14 }}>
                  {c.text}{" "}
                  {c.auftrag && <Link href={`/auftraege/${c.auftrag}`}>Öffnen</Link>}
                  {c.geraet && <Link href={`/inventar/${c.geraet}`}>Öffnen</Link>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid">
        <section className="card" aria-labelledby="h-details">
          <h2 id="h-details" className="card__title">Details</h2>
          <dl className="dl">
            <div><dt>Veranstaltung</dt><dd>{timeRange(order.starts_at, order.ends_at)}</dd></div>
            {order.setup_from && <div><dt>Aufbau ab</dt><dd>{dtFmt.format(new Date(order.setup_from))}</dd></div>}
            {order.teardown_until && <div><dt>Abbau bis</dt><dd>{dtFmt.format(new Date(order.teardown_until))}</dd></div>}
            <div><dt>Ort</dt><dd>{order.location ?? "–"}</dd></div>
            <div><dt>Auftraggeber</dt><dd>{order.client ?? "–"}</dd></div>
            <div><dt>Verantwortlich</dt><dd>{nameOf(order.lead_id)}</dd></div>
          </dl>
          {[["Beschreibung", order.description], ["Technische Anforderungen", order.requirements], ["Aufbauplan", order.setup_plan]].map(([l, t]) =>
            t ? (
              <div key={l}>
                <h3 style={{ margin: "0 0 4px", fontSize: 14 }}>{l}</h3>
                <p className="text-soft" style={{ margin: 0, fontSize: 14, lineHeight: 1.5, whiteSpace: "pre-line" }}>{t}</p>
              </div>
            ) : null,
          )}
        </section>

        <section className="card" aria-labelledby="h-team">
          <h2 id="h-team" className="card__title">Team</h2>
          {(members ?? []).length === 0 && <p className="muted" style={{ margin: 0 }}>Noch niemand eingeteilt.</p>}
          <ul className="list">
            {(members ?? []).map((m) => (
              <li key={m.user_id} className="list__row">
                <span style={{ display: "flex", flexDirection: "column" }}>
                  <strong style={{ fontSize: 14 }}>{nameOf(m.user_id)}</strong>
                  <span className="muted" style={{ fontSize: 12 }}>{m.task ?? "ohne Aufgabe"}{m.hours !== null ? ` · ${String(m.hours).replace(".", ",")} h` : ""}</span>
                </span>
                {edit && !closed && (
                  <ActionForm action={removeMember} submitLabel="Entfernen" pendingLabel="…" variant="danger" className="form no-print">
                    <input type="hidden" name="order_id" value={order.id} />
                    <input type="hidden" name="user_id" value={m.user_id} />
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
          {edit && !closed && (
            <ActionForm action={addMember} submitLabel="Zum Team hinzufügen" variant="secondary" className="form no-print">
              <input type="hidden" name="order_id" value={order.id} />
              <div className="form__row">
                <SelectField label="Person" name="user_id" defaultValue="" required>
                  <option value="" disabled>Bitte wählen</option>
                  {((memberChoices ?? []) as { id: string; name: string }[]).filter((m) => !teamIds.has(m.id)).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </SelectField>
                <Field label="Aufgabe (optional)" name="task" maxLength={80} hint="z. B. Ton, Licht, Bühne" />
              </div>
            </ActionForm>
          )}
        </section>
      </div>

      <div className="grid">
        <section className="card" aria-labelledby="h-geraete">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <h2 id="h-geraete" className="card__title" style={{ margin: 0 }}>Packliste {resList.length > 0 && <span className="muted" style={{ fontSize: 14, fontWeight: 400 }}>({packedCount}/{resList.length} eingepackt · {returnedCount} zurück)</span>}</h2>
            <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {canTick && order.status !== "abgebrochen" && resList.length > 0 && (
                <Link className="btn no-print" href={`/auftraege/${order.id}/packliste`}>Per Scan abhaken</Link>
              )}
              {can(user, "inventory.view") && resList.length > 0 && (
                <Link className="btn no-print" href={`/inventar/etiketten?ids=${resList.map((r) => r.item.id).join(",")}`}>Etiketten</Link>
              )}
            </span>
          </div>
          {resList.length > 0 && (
            <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={resList.length * 2} aria-valuenow={packedCount + returnedCount} aria-label="Packliste erledigt">
              <div style={{ width: `${Math.round(((packedCount + returnedCount) / (resList.length * 2)) * 100)}%` }} />
            </div>
          )}
          {resList.length === 0 && <p className="muted" style={{ margin: 0 }}>Noch keine Geräte reserviert.</p>}
          <ul className="list">
            {resList.map((r) => {
              const item = r.item;
              return (
                <li key={r.id} className="list__row" style={{ flexWrap: "wrap" }}>
                  <span style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
                    {can(user, "inventory.view") ? <Link href={`/inventar/${item.id}`}>{item.name}</Link> : <strong>{item.name}</strong>}
                    <span className="muted" style={{ fontSize: 12 }}>
                      {item.inventory_number}{r.quantity > 1 ? ` · ${r.quantity} Stück` : ""}
                      {r.packed_at ? ` · eingepackt von ${nameOf(r.packed_by)}` : ""}
                      {r.returned_at ? ` · zurück von ${nameOf(r.returned_by)}` : ""}
                    </span>
                  </span>
                  <span style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                    <ConditionBadge condition={item.condition} />
                    {canTick && order.status !== "abgebrochen" ? (
                      <>
                        {!r.returned_at && (
                          <ActionForm action={packMark} submitLabel={r.packed_at ? "✓ Eingepackt" : "Einpacken"} pendingLabel="…" variant={r.packed_at ? "secondary" : "primary"} className="form no-print">
                            <input type="hidden" name="order_id" value={order.id} />
                            <input type="hidden" name="reservation_id" value={r.id} />
                            <input type="hidden" name="step" value="gepackt" />
                            <input type="hidden" name="done" value={r.packed_at ? "0" : "1"} />
                          </ActionForm>
                        )}
                        {r.packed_at && (
                          <ActionForm action={packMark} submitLabel={r.returned_at ? "✓ Zurück" : "Zurück"} pendingLabel="…" variant={r.returned_at ? "secondary" : "primary"} className="form no-print">
                            <input type="hidden" name="order_id" value={order.id} />
                            <input type="hidden" name="reservation_id" value={r.id} />
                            <input type="hidden" name="step" value="zurueck" />
                            <input type="hidden" name="done" value={r.returned_at ? "0" : "1"} />
                          </ActionForm>
                        )}
                      </>
                    ) : (
                      <span className="print-only">☐ eingepackt ☐ zurück</span>
                    )}
                    {edit && !closed && !r.packed_at && (
                      <ActionForm action={releaseItem} submitLabel="Freigeben" pendingLabel="…" variant="danger" className="form no-print">
                        <input type="hidden" name="order_id" value={order.id} />
                        <input type="hidden" name="reservation_id" value={r.id} />
                      </ActionForm>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
          {closed && packedCount > returnedCount && (
            <p className="notice notice--warn" style={{ margin: 0 }}>{packedCount - returnedCount} eingepackte(s) Gerät(e) noch nicht zurück.</p>
          )}
          {packTemplates.length > 0 && (
            <ActionForm action={packFromTemplate} submitLabel="Geräte aus Vorlage übernehmen" variant="secondary" className="form no-print">
              <input type="hidden" name="order_id" value={order.id} />
              <SelectField label="Auftragsvorlage" name="template_id" defaultValue="" required>
                <option value="" disabled>Bitte wählen</option>
                {packTemplates.map((t) => <option key={t.id} value={t.id}>{t.title} ({t.count} {t.count === 1 ? "Gerät" : "Geräte"})</option>)}
              </SelectField>
            </ActionForm>
          )}
          {edit && !closed && (items ?? []).length > 0 && (
            <ActionForm action={reserveItem} submitLabel="Gerät reservieren" variant="secondary" className="form no-print">
              <input type="hidden" name="order_id" value={order.id} />
              <div className="form__row">
                <SelectField label="Gerät aus dem Inventar" name="item_id" defaultValue="" required>
                  <option value="" disabled>Bitte wählen</option>
                  {(items ?? []).map((i) => <option key={i.id} value={i.id}>{i.name} ({i.inventory_number}){i.quantity > 1 ? ` – ${i.quantity} Stück` : ""}</option>)}
                </SelectField>
                <Field label="Menge" name="quantity" type="number" min={1} defaultValue="1" />
              </div>
              <p className="muted" style={{ margin: 0, fontSize: 12 }}>Zeitraum: {timeRange(order.setup_from ?? order.starts_at, order.teardown_until ?? order.ends_at)}. Überschneidungen werden abgelehnt.</p>
            </ActionForm>
          )}
        </section>

        <section className="card" aria-labelledby="h-checkliste">
          <h2 id="h-checkliste" className="card__title">Checkliste {total > 0 && <span className="muted" style={{ fontSize: 14, fontWeight: 400 }}>({done}/{total})</span>}</h2>
          {total > 0 && (
            <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label="Checkliste erledigt">
              <div style={{ width: `${Math.round((done / total) * 100)}%` }} />
            </div>
          )}
          <ul className="list">
            {(checklist ?? []).map((c) => (
              <li key={c.id} className="list__row">
                <span style={{ display: "flex", flexDirection: "column" }}>
                  <span style={{ fontSize: 14, textDecoration: c.done ? "line-through" : undefined, color: c.done ? "var(--text-muted)" : undefined }}>{c.text}</span>
                  {c.done && <span className="muted" style={{ fontSize: 12 }}>erledigt von {nameOf(c.done_by)}</span>}
                </span>
                <span className="no-print" style={{ display: "flex", gap: 6 }}>
                  {canTick && (
                    <ActionForm action={toggleChecklistItem} submitLabel={c.done ? "Wieder öffnen" : "Erledigt"} pendingLabel="…" variant={c.done ? "secondary" : "primary"} className="form">
                      <input type="hidden" name="order_id" value={order.id} />
                      <input type="hidden" name="item_id" value={c.id} />
                      <input type="hidden" name="done" value={c.done ? "0" : "1"} />
                    </ActionForm>
                  )}
                  {edit && (
                    <ActionForm action={removeChecklistItem} submitLabel="Löschen" pendingLabel="…" variant="danger" className="form">
                      <input type="hidden" name="order_id" value={order.id} />
                      <input type="hidden" name="item_id" value={c.id} />
                    </ActionForm>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {canTick && (
            <ActionForm action={addChecklistItem} submitLabel="Punkt hinzufügen" variant="secondary" className="form no-print">
              <input type="hidden" name="order_id" value={order.id} />
              <Field label="Neuer Punkt" name="text" required maxLength={200} hint="z. B. „Funkfrequenzen prüfen“" />
            </ActionForm>
          )}
          {canTick && !closed && checklistTemplates.length > 0 && (
            <ActionForm action={checklistFromTemplate} submitLabel="Aus Vorlage übernehmen" variant="secondary" className="form no-print">
              <input type="hidden" name="order_id" value={order.id} />
              <SelectField label="Checkliste aus Vorlage" name="template_id" required defaultValue="">
                <option value="" disabled>– Vorlage wählen –</option>
                {checklistTemplates.map((t) => <option key={t.id} value={t.id}>{t.title} ({t.count} Punkte)</option>)}
              </SelectField>
            </ActionForm>
          )}
        </section>
      </div>

      {(can(user, "tasks.view") || can(user, "tasks.manage")) && (
        <Suspense fallback={null}>
          <OrderTasks orderId={order.id} canCreate={can(user, "tasks.manage")} />
        </Suspense>
      )}

      <Suspense fallback={null}>
        <FileAttachments kind="order" id={order.id} user={user} />
      </Suspense>

      {(edit || order.report || order.problems) && (
        <section className="card" aria-labelledby="h-abschluss">
          <h2 id="h-abschluss" className="card__title">Abschluss</h2>
          {edit ? (
            <ActionForm action={saveReport} submitLabel="Abschlussbericht speichern">
              <input type="hidden" name="order_id" value={order.id} />
              <div className="field">
                <label htmlFor="report">Abschlussbericht</label>
                <textarea id="report" name="report" rows={4} maxLength={8000} defaultValue={order.report} />
              </div>
              <div className="field">
                <label htmlFor="problems">Aufgetretene Probleme</label>
                <textarea id="problems" name="problems" rows={3} maxLength={4000} defaultValue={order.problems} />
              </div>
              {(members ?? []).length > 0 && (
                <fieldset className="fieldset">
                  <legend>Arbeitszeiten (Stunden)</legend>
                  <div className="form__row">
                    {(members ?? []).map((m) => (
                      <Field key={m.user_id} label={nameOf(m.user_id)} name={`hours_${m.user_id}`} inputMode="decimal" defaultValue={m.hours !== null ? String(m.hours).replace(".", ",") : ""} />
                    ))}
                  </div>
                </fieldset>
              )}
            </ActionForm>
          ) : (
            <>
              {order.report && <p className="text-soft" style={{ margin: 0, whiteSpace: "pre-line" }}>{order.report}</p>}
              {order.problems && <p className="text-soft" style={{ margin: 0, whiteSpace: "pre-line" }}><strong>Probleme:</strong> {order.problems}</p>}
            </>
          )}
          <p className="muted" style={{ margin: 0, fontSize: 12 }}>Fotos und Dateien hängst du unter „Dateien“ an. Digitale Unterschriften kommen in einem späteren Schritt.</p>
        </section>
      )}

      {can(user, "templates.use") && (
        <section className="card no-print" aria-labelledby="h-als-vorlage">
          <h2 id="h-als-vorlage" className="card__title">Als Vorlage speichern</h2>
          <p className="muted" style={{ marginTop: 0, fontSize: 14 }}>Übernimmt Zeiten (Uhrzeit, Dauer, Auf- und Abbau), Beschreibung, Anforderungen, Aufbauplan, Checkliste und reservierte Geräte – ohne Datum und ohne Team.</p>
          <ActionForm action={templateFromOrder} submitLabel="Vorlage erstellen" variant="secondary">
            <input type="hidden" name="order_id" value={order.id} />
            <div className="form__row">
              <Field label="Name der Vorlage" name="title" maxLength={120} placeholder={order.title} />
              {(can(user, "templates.manage") || can(user, "templates.approve")) ? (
                <SelectField label="Sichtbar für" name="scope" defaultValue="privat">
                  <option value="privat">Nur mich</option>
                  <option value="gemeinsam">Alle im AK{can(user, "templates.approve") ? "" : " (nach Freigabe)"}</option>
                </SelectField>
              ) : <input type="hidden" name="scope" value="privat" />}
            </div>
          </ActionForm>
        </section>
      )}

      <section className="card" aria-labelledby="h-verlauf">
        <h2 id="h-verlauf" className="card__title">Verlauf</h2>
        <ul className="list">
          {(history ?? []).map((h) => (
            <li key={h.id} className="list__row" style={{ flexWrap: "wrap" }}>
              <span style={{ fontSize: 14 }}>{(HISTORY[h.kind] ?? (() => h.kind))(h.data as Record<string, unknown>)}</span>
              <span className="muted" style={{ fontSize: 12 }}>{hFmt.format(new Date(h.occurred_at))} · {nameOf(h.actor_id)}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

/** Aufgaben, die zu diesem Auftrag gehören (Phase 4). */
async function OrderTasks({ orderId, canCreate }: { orderId: string; canCreate: boolean }) {
  const supabase = await createClient();
  const { data: tasks } = await supabase.from("tasks").select("id, task_number, title, status, progress").eq("order_id", orderId).order("task_number");
  return (
    <section className="card" aria-labelledby="h-aufgaben">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <h2 id="h-aufgaben" className="card__title">Aufgaben</h2>
        {canCreate && <Link className="btn no-print" href={`/aufgaben/neu?auftrag=${orderId}`}>+ Aufgabe</Link>}
      </div>
      {(tasks ?? []).length === 0 ? <p className="muted">Keine Aufgaben zu diesem Auftrag.</p> : (
        <ul className="list">
          {(tasks ?? []).map((t) => (
            <li key={t.id} className="list__row">
              <Link href={`/aufgaben/${t.id}`}>{t.title}</Link>
              <span className={`chip ${TONE_CLASS[taskStatusTone(t.status)]}`}>{taskStatusLabel(t.status)}{t.progress > 0 && t.status !== "erledigt" ? ` · ${t.progress} %` : ""}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
