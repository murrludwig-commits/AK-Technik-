import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { Field, SelectField } from "@/components/form/Field";
import { TemplateExport } from "@/components/templates/TemplateExport";
import { can, requireUser } from "@/lib/auth";
import { CLOSED_STATUS } from "@/lib/orders";
import { createClient } from "@/lib/supabase/server";
import { SCOPE_LABEL, TEMPLATE_STATUS, exportSections, isTemplateKind, kindLabel, showKind, type ExportInput, type TemplateContent } from "@/lib/templates";
import { addDays, berlinDay } from "@/lib/time";
import {
  archiveTemplate, checklistFromTemplate, copyTemplate, orderFromTemplate, restoreTemplateVersion,
  reviewTemplate, sendTemplateMessage, toggleTemplateFavorite,
} from "../actions";

export const metadata: Metadata = { title: "Vorlage" };

type Search = Promise<{ ok?: string }>;
const dtFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" });
const oFmt = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

const NOTICES: Record<string, string> = {
  gespeichert: "Vorlage gespeichert.",
  freigegeben: "Vorlage freigegeben – sie ist jetzt für alle sichtbar.",
  abgelehnt: "Vorlage abgelehnt. Die Person wurde benachrichtigt.",
  archiviert: "Vorlage archiviert.",
  wiederhergestellt: "Vorlage wiederhergestellt.",
  kopiert: "Private Kopie angelegt.",
  version: "Ältere Version als neue Version wiederhergestellt.",
  "aus-auftrag": "Vorlage aus dem Auftrag erstellt. Prüfe Name und Inhalt.",
};

/** Heute (Berlin) – als Funktion, damit es beim Abruf bestimmt wird. */
function today(): string {
  return berlinDay(new Date());
}
function nowIso(): string {
  return new Date().toISOString();
}

export default function TemplatePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Template params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Template({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  const user = await requireUser();
  if (!can(user, "templates.use")) return <NoAccess permission="templates.use" />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const notice = NOTICES[(await searchParams).ok ?? ""];
  const supabase = await createClient();

  const { data: t } = await supabase.from("templates")
    .select("*, type:template_types(id, label, kind)").eq("id", id).maybeSingle();
  if (!t || !t.type || !isTemplateKind(t.type.kind)) notFound();
  const kind = t.type.kind;
  const content = t.content as TemplateContent;
  const approver = can(user, "templates.approve");
  const own = t.owner_id === user.id;
  const canEdit = t.scope === "privat" ? own : approver || (own && can(user, "templates.manage"));
  const usable = t.status === "freigegeben" && !t.archived_at;
  const itemIds = (content.items ?? []).map((i) => i.item_id);
  const canOrders = kind === "auftrag" && can(user, "orders.create");
  const canChecklist = (kind === "checkliste" || kind === "dokument") && content.checklist.length > 0;
  const canChat = kind === "nachricht" && can(user, "chat.use") && content.body.trim().length > 0;

  const [{ data: fav }, { data: versions }, { data: members }, { data: itemRows }, { data: orderType }, { data: orders }, { data: chats }] = await Promise.all([
    supabase.from("template_favorites").select("template_id").eq("template_id", id).maybeSingle(),
    canEdit ? supabase.from("template_versions").select("version, title, created_at, created_by").eq("template_id", id).order("version", { ascending: false }).limit(30) : Promise.resolve({ data: [] }),
    supabase.rpc("active_members"),
    itemIds.length && can(user, "inventory.view") ? supabase.from("items").select("id, name").in("id", itemIds) : Promise.resolve({ data: [] }),
    content.type_id ? supabase.from("order_types").select("name").eq("id", content.type_id).maybeSingle() : Promise.resolve({ data: null }),
    canChecklist && usable
      ? supabase.from("orders").select("id, title, order_number, starts_at, status").gte("ends_at", nowIso()).order("starts_at").limit(60)
      : Promise.resolve({ data: [] }),
    canChat && usable ? supabase.rpc("chat_list") : Promise.resolve({ data: [] }),
  ]);
  const names = new Map(((members ?? []) as { id: string; name: string }[]).map((m) => [m.id, m.name]));
  const nameOf = (uid: string | null) => (uid ? (uid === user.id ? "dir" : names.get(uid) ?? "ehemaliges Mitglied") : "–");
  const itemNames = Object.fromEntries(((itemRows ?? []) as { id: string; name: string }[]).map((i) => [i.id, i.name]));
  const input: ExportInput = {
    title: t.title, typeLabel: t.type.label, description: t.description, kind, content, itemNames,
    orderTypeName: (orderType as { name: string } | null)?.name ?? null,
  };
  const sections = exportSections(input);
  const st = TEMPLATE_STATUS[t.status];
  const openOrders = ((orders ?? []) as { id: string; title: string; order_number: string; starts_at: string; status: string }[])
    .filter((o) => !CLOSED_STATUS.includes(o.status));
  const chatList = (chats ?? []) as { id: string; title: string }[];

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/vorlagen">Vorlagen</Link> / {t.type.label}</p>
          <h1 className="page-title">{t.title}</h1>
          <div className="tpl-card__meta" style={{ marginTop: 6 }}>
            {showKind(t.type.label, kind) && <span className="chip chip--info">{kindLabel(kind)}</span>}
            <span className="chip">{SCOPE_LABEL[t.scope]}</span>
            {t.scope === "gemeinsam" && st && <span className={`chip chip--${st.tone}`}>{st.label}</span>}
            {t.archived_at && <span className="chip">Archiviert</span>}
            <span className="muted" style={{ fontSize: 13 }}>Version {t.version} · von {nameOf(t.owner_id)}</span>
          </div>
        </div>
        <div className="no-print" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-start" }}>
          {!t.archived_at && (
            <ActionForm action={toggleTemplateFavorite} submitLabel={fav ? "★ Favorit" : "☆ Merken"} pendingLabel="…" variant="secondary" className="form">
              <input type="hidden" name="template_id" value={t.id} />
              <input type="hidden" name="on" value={fav ? "0" : "1"} />
            </ActionForm>
          )}
          {canEdit && !t.archived_at && <Link href={`/vorlagen/${t.id}/bearbeiten`} className="btn">Bearbeiten</Link>}
          <ActionForm action={copyTemplate} submitLabel="Als private Kopie" pendingLabel="…" variant="secondary" className="form">
            <input type="hidden" name="template_id" value={t.id} />
          </ActionForm>
        </div>
      </header>

      {notice && <p role="status" className="notice notice--ok">{notice}</p>}
      {t.status === "abgelehnt" && <p className="notice notice--error">Abgelehnt{t.review_note ? `: ${t.review_note}` : "."} Nach einer Änderung geht die Vorlage erneut zur Freigabe.</p>}
      {t.status === "wartet" && !approver && <p className="notice notice--warn">Diese Vorlage wartet auf die Freigabe durch einen Admin und ist bis dahin nur für dich sichtbar.</p>}

      {approver && t.status === "wartet" && (
        <section className="card no-print" aria-labelledby="h-freigabe" style={{ borderColor: "var(--warn-fg)" }}>
          <h2 id="h-freigabe" className="card__title">Freigabe</h2>
          <p className="muted" style={{ marginTop: 0 }}>Eingereicht von {nameOf(t.updated_by)}. Prüfe den Inhalt unten.</p>
          <ActionForm action={reviewTemplate} submitLabel="Entscheidung speichern" variant="primary">
            <input type="hidden" name="template_id" value={t.id} />
            <fieldset className="fieldset">
              <legend>Entscheidung</legend>
              <label className="check"><input type="radio" name="decision" value="ja" defaultChecked /> Freigeben</label>
              <label className="check"><input type="radio" name="decision" value="nein" /> Ablehnen</label>
            </fieldset>
            <Field label="Hinweis an die Person (bei Ablehnung Pflicht)" name="note" maxLength={500} />
          </ActionForm>
        </section>
      )}

      {canOrders && usable && (
        <section className="card no-print" aria-labelledby="h-anlegen">
          <h2 id="h-anlegen" className="card__title">Auftrag aus dieser Vorlage anlegen</h2>
          <ActionForm action={orderFromTemplate} submitLabel="Auftrag anlegen" pendingLabel="Wird angelegt …">
            <input type="hidden" name="template_id" value={t.id} />
            <div className="form__row">
              <Field label="Datum" name="date" type="date" required min={today()} defaultValue={addDays(today(), 7)} />
              <Field label="Beginn" name="start_time" type="time" defaultValue={content.start_time ?? ""} required={!content.start_time} hint={content.start_time ? "Aus der Vorlage" : "Die Vorlage hat keine Uhrzeit"} />
              <Field label="Titel (optional)" name="title" maxLength={120} placeholder={t.title} />
              <Field label="Ort (optional)" name="location" maxLength={120} placeholder={content.location || "aus der Vorlage"} />
            </div>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              Übernommen werden Beschreibung, Anforderungen, Aufbauplan, Checkliste ({content.checklist.length}) und Geräte ({itemIds.length}).
              Geräte, die zu der Zeit schon belegt sind, werden nicht reserviert – du bekommst einen Hinweis.
            </p>
          </ActionForm>
        </section>
      )}

      {canChecklist && usable && (
        <section className="card no-print" aria-labelledby="h-checkliste-uebernehmen">
          <h2 id="h-checkliste-uebernehmen" className="card__title">Checkliste in einen Auftrag übernehmen</h2>
          {openOrders.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>Es gibt keine anstehenden Aufträge, die du sehen kannst.</p>
          ) : (
            <ActionForm action={checklistFromTemplate} submitLabel={`${content.checklist.length} Punkte übernehmen`} variant="secondary">
              <input type="hidden" name="template_id" value={t.id} />
              <SelectField label="Auftrag" name="order_id" required defaultValue="">
                <option value="" disabled>– Auftrag wählen –</option>
                {openOrders.map((o) => <option key={o.id} value={o.id}>{o.order_number} · {o.title} · {oFmt.format(new Date(o.starts_at))}</option>)}
              </SelectField>
            </ActionForm>
          )}
        </section>
      )}

      {canChat && usable && (
        <section className="card no-print" aria-labelledby="h-senden">
          <h2 id="h-senden" className="card__title">In einen Chat senden</h2>
          <ActionForm action={sendTemplateMessage} submitLabel="Senden" variant="secondary">
            <input type="hidden" name="template_id" value={t.id} />
            <SelectField label="Chat" name="conversation_id" required defaultValue="">
              <option value="" disabled>– Chat wählen –</option>
              {chatList.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </SelectField>
          </ActionForm>
        </section>
      )}

      <section className="card tpl-preview" aria-labelledby="h-inhalt">
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <h2 id="h-inhalt" className="card__title" style={{ margin: 0 }}>Inhalt</h2>
          <TemplateExport input={input} copyText={kind === "nachricht" ? content.body : undefined} />
        </div>
        {t.description && <p className="muted">{t.description}</p>}
        {sections.length === 0 && <p className="muted">Diese Vorlage ist noch leer.</p>}
        {sections.map((s) => (
          <div key={s.heading}>
            <h3>{s.heading}</h3>
            {s.checklist ? <ul>{s.lines.map((l, i) => <li key={i}>{l}</li>)}</ul> : s.lines.map((l, i) => <p key={i}>{l || " "}</p>)}
          </div>
        ))}
      </section>

      {canEdit && (versions ?? []).length > 1 && (
        <section className="card no-print" aria-labelledby="h-versionen">
          <h2 id="h-versionen" className="card__title">Versionen</h2>
          <ul className="list">
            {((versions ?? []) as { version: number; title: string; created_at: string; created_by: string | null }[]).map((v) => (
              <li key={v.version} className="list__row" style={{ flexWrap: "wrap" }}>
                <span>Version {v.version}{v.version === t.version ? " (aktuell)" : ""} · {v.title}</span>
                <span className="muted" style={{ fontSize: 12 }}>{dtFmt.format(new Date(v.created_at))} · {nameOf(v.created_by)}</span>
                {v.version !== t.version && !t.archived_at && (
                  <ActionForm action={restoreTemplateVersion} submitLabel="Wiederherstellen" pendingLabel="…" variant="secondary" className="form">
                    <input type="hidden" name="template_id" value={t.id} />
                    <input type="hidden" name="version" value={v.version} />
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {canEdit && (
        <div className="no-print" style={{ marginTop: 16 }}>
          <ActionForm action={archiveTemplate} submitLabel={t.archived_at ? "Wiederherstellen" : "Archivieren"} variant={t.archived_at ? "secondary" : "danger"} className="form">
            <input type="hidden" name="template_id" value={t.id} />
            <input type="hidden" name="archive" value={t.archived_at ? "0" : "1"} />
          </ActionForm>
        </div>
      )}
    </>
  );
}
