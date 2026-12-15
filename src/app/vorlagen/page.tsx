import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { Field, SelectField } from "@/components/form/Field";
import { can, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { SCOPE_LABEL, TEMPLATE_KINDS, TEMPLATE_STATUS, isTemplateKind, kindLabel, showKind } from "@/lib/templates";
import { saveTemplateType, toggleTemplateFavorite } from "./actions";

export const metadata: Metadata = { title: "Vorlagen" };

type Search = Promise<{ bereich?: string; art?: string; verwendung?: string; q?: string }>;
const dFmt = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Berlin" });

const AREAS = [
  ["alle", "Alle"],
  ["gemeinsam", "Gemeinsame Bibliothek"],
  ["privat", "Meine privaten"],
  ["favoriten", "Favoriten"],
  ["freigabe", "Wartet auf Freigabe"],
  ["archiv", "Archiv"],
] as const;

interface Row {
  id: string; title: string; description: string; scope: string; status: string; version: number;
  owner_id: string | null; archived_at: string | null; updated_at: string;
  type: { id: string; label: string; kind: string } | null;
}

export default function TemplatesPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Templates searchParams={searchParams} />
    </Suspense>
  );
}

async function Templates({ searchParams }: { searchParams: Search }) {
  const user = await requireUser();
  if (!can(user, "templates.use")) return <NoAccess permission="templates.use" />;
  const { bereich = "alle", art = "", verwendung = "", q = "" } = await searchParams;
  const approver = can(user, "templates.approve");
  const supabase = await createClient();

  let query = supabase.from("templates")
    .select("id, title, description, scope, status, version, owner_id, archived_at, updated_at, type:template_types!inner(id, label, kind)")
    .order("title").limit(500);
  query = bereich === "archiv" ? query.not("archived_at", "is", null) : query.is("archived_at", null);
  if (bereich === "gemeinsam") query = query.eq("scope", "gemeinsam");
  if (bereich === "privat") query = query.eq("scope", "privat");
  if (bereich === "freigabe") query = query.eq("status", "wartet");
  if (/^[0-9a-f-]{36}$/.test(art)) query = query.eq("type_id", art);
  if (isTemplateKind(verwendung)) query = query.eq("type.kind", verwendung);
  const term = q.replace(/[,()*%\\]/g, " ").trim().slice(0, 60);
  if (term) query = query.or(`title.ilike.*${term}*,description.ilike.*${term}*`);

  const [{ data, error }, { data: favs }, { data: types }] = await Promise.all([
    query,
    supabase.from("template_favorites").select("template_id"),
    supabase.from("template_types").select("id, label, kind, sort").order("sort"),
  ]);
  const favSet = new Set((favs ?? []).map((f) => f.template_id as string));
  let rows = (data ?? []) as unknown as Row[];
  if (bereich === "favoriten") rows = rows.filter((r) => favSet.has(r.id));
  // Favoriten zuerst
  rows = [...rows].sort((a, b) => Number(favSet.has(b.id)) - Number(favSet.has(a.id)));
  const waiting = approver ? ((data ?? []) as unknown as Row[]).filter((r) => r.status === "wartet").length : 0;
  const link = (o: Record<string, string>) => `/vorlagen?${new URLSearchParams({ bereich, ...(art ? { art } : {}), ...(verwendung ? { verwendung } : {}), ...(q ? { q } : {}), ...o })}`;

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>Vorlagen und Dokumente</p>
          <h1 className="page-title">Vorlagen</h1>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Link href="/vorlagen/neu" className="btn btn--primary">+ Neue Vorlage</Link>
        </div>
      </header>

      {approver && waiting > 0 && bereich !== "freigabe" && (
        <p className="notice notice--warn">{waiting} {waiting === 1 ? "Vorlage wartet" : "Vorlagen warten"} auf deine Freigabe. <Link href={link({ bereich: "freigabe" })}>Anzeigen</Link></p>
      )}

      <nav aria-label="Bereich" className="tabs" style={{ marginBottom: 12, flexWrap: "wrap" }}>
        {AREAS.map(([k, l]) => <Link key={k} href={link({ bereich: k })} aria-current={bereich === k ? "page" : undefined}>{l}</Link>)}
      </nav>

      <form className="toolbar" role="search" aria-label="Vorlagen suchen">
        <input type="hidden" name="bereich" value={bereich} />
        <div className="field" style={{ flex: "1 1 220px" }}>
          <label htmlFor="q">Suche</label>
          <input id="q" name="q" type="search" defaultValue={q} placeholder="Name oder Beschreibung" />
        </div>
        <div className="field" style={{ flex: "0 1 200px" }}>
          <label htmlFor="art">Art</label>
          <select id="art" name="art" defaultValue={art}>
            <option value="">Alle Arten</option>
            {(types ?? []).map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </div>
        <div className="field" style={{ flex: "0 1 180px" }}>
          <label htmlFor="verwendung">Verwendung</label>
          <select id="verwendung" name="verwendung" defaultValue={verwendung}>
            <option value="">Alle</option>
            {TEMPLATE_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
          </select>
        </div>
        <button type="submit" className="btn">Filtern</button>
      </form>

      {error && <p className="notice notice--error">Vorlagen konnten nicht geladen werden: {error.message}</p>}
      {!error && rows.length === 0 && (
        <p className="muted">
          {bereich === "favoriten" ? "Du hast noch keine Favoriten. Öffne eine Vorlage und tippe auf den Stern." : "Keine Vorlagen in dieser Ansicht."}{" "}
          {bereich === "alle" && !term && <Link href="/vorlagen/neu">Erste Vorlage anlegen</Link>}
        </p>
      )}

      {rows.length > 0 && (
        <ul className="tpl-list" aria-label="Vorlagen">
          {rows.map((r) => {
            const st = TEMPLATE_STATUS[r.status];
            const fav = favSet.has(r.id);
            return (
              <li key={r.id} className="tpl-card">
                <div className="tpl-card__main">
                  <Link href={`/vorlagen/${r.id}`} className="tpl-card__title">{r.title}</Link>
                  <div className="tpl-card__meta">
                    <span className="chip">{r.type?.label ?? "–"}</span>
                    {r.type && showKind(r.type.label, r.type.kind) && <span className="chip chip--info">{kindLabel(r.type.kind)}</span>}
                    <span className="chip">{SCOPE_LABEL[r.scope]}</span>
                    {r.scope === "gemeinsam" && r.status !== "freigegeben" && st && <span className={`chip chip--${st.tone}`}>{st.label}</span>}
                    {r.archived_at && <span className="chip">Archiviert</span>}
                  </div>
                  {r.description && <p className="muted tpl-card__desc">{r.description}</p>}
                  <span className="muted" style={{ fontSize: 12 }}>Version {r.version} · geändert {dFmt.format(new Date(r.updated_at))}</span>
                </div>
                {!r.archived_at && (
                  <ActionForm action={toggleTemplateFavorite} submitLabel={fav ? "★ Favorit" : "☆ Merken"} pendingLabel="…" variant="secondary" className="form tpl-card__fav">
                    <input type="hidden" name="template_id" value={r.id} />
                    <input type="hidden" name="on" value={fav ? "0" : "1"} />
                  </ActionForm>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {approver && (
        <section className="card" aria-labelledby="h-arten" style={{ marginTop: 20 }}>
          <h2 id="h-arten" className="card__title">Vorlagenarten</h2>
          <ul className="list">
            {(types ?? []).map((t) => (
              <li key={t.id} className="list__row"><span>{t.label}</span><span className="muted">{kindLabel(t.kind)}</span></li>
            ))}
          </ul>
          <ActionForm action={saveTemplateType} submitLabel="Art anlegen" variant="secondary">
            <Field label="Neue Vorlagenart" name="label" required minLength={2} maxLength={60} hint="z. B. „Lichtplan“ oder „Übergabeprotokoll“" />
            <SelectField label="Verwendung" name="kind" defaultValue="dokument">
              {TEMPLATE_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label} – {k.hint}</option>)}
            </SelectField>
          </ActionForm>
        </section>
      )}
    </>
  );
}
