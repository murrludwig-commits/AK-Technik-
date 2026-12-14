import type { Metadata } from "next";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { Field, SelectField } from "@/components/form/Field";
import { can, requireUser } from "@/lib/auth";
import { LOCATION_KINDS } from "@/lib/inventory";
import { loadMasterData } from "@/lib/inventory-data";
import { createClient } from "@/lib/supabase/server";
import { deleteCategory, deleteLocation, saveCategory, saveLocation } from "../actions";
import { InventarTabs } from "../InventarTabs";

export const metadata: Metadata = { title: "Kategorien & Lagerorte" };

export default function MasterDataPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <MasterData />
    </Suspense>
  );
}

async function MasterData() {
  const user = await requireUser();
  if (!can(user, "inventory.edit")) return <NoAccess permission="inventory.edit" />;
  const supabase = await createClient();
  const [{ categories, locations }, { data: items }] = await Promise.all([
    loadMasterData(),
    supabase.from("items").select("category_id, location_id"),
  ]);
  const catCount = new Map<string, number>();
  const locCount = new Map<string, number>();
  for (const i of items ?? []) {
    if (i.category_id) catCount.set(i.category_id, (catCount.get(i.category_id) ?? 0) + 1);
    if (i.location_id) locCount.set(i.location_id, (locCount.get(i.location_id) ?? 0) + 1);
  }
  const hasChildren = new Set(locations.map((l) => l.parent_id).filter(Boolean));
  const kindLabel = new Map<string, string>(LOCATION_KINDS.map((k) => [k.key, k.label]));

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>Inventar</p>
          <h1 className="page-title">Kategorien &amp; Lagerorte</h1>
        </div>
      </header>
      <InventarTabs user={user} current="stammdaten" />

      <div className="grid">
        <section className="card" aria-labelledby="h-orte">
          <h2 id="h-orte" className="card__title">Lagerorte</h2>
          <ul className="list">
            {locations.length === 0 && <li className="muted">Noch keine Lagerorte.</li>}
            {locations.map((l) => (
              <li key={l.id} className="list__row">
                <span style={{ paddingLeft: l.depth * 18, display: "flex", flexDirection: "column" }}>
                  <span style={{ fontWeight: 600, fontSize: 14 }}>{l.name}</span>
                  <span className="muted" style={{ fontSize: 12 }}>{kindLabel.get(l.kind) ?? l.kind} · {locCount.get(l.id) ?? 0} Geräte</span>
                </span>
                {!locCount.get(l.id) && !hasChildren.has(l.id) && (
                  <ActionForm action={deleteLocation} submitLabel="Löschen" pendingLabel="…" variant="danger">
                    <input type="hidden" name="location_id" value={l.id} />
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
          <h3 style={{ margin: "8px 0 0", fontSize: 15 }}>Neuer Lagerort</h3>
          <ActionForm action={saveLocation} submitLabel="Lagerort anlegen">
            <div className="form__row">
              <Field label="Name" name="name" required maxLength={60} hint="z. B. Technikraum, Regal A, Fach 3" />
              <SelectField label="Art" name="kind" defaultValue="lager">
                {LOCATION_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
              </SelectField>
            </div>
            <SelectField label="Liegt in (optional)" name="parent_id" defaultValue="">
              <option value="">– oberste Ebene –</option>
              {locations.map((l) => <option key={l.id} value={l.id}>{l.path}</option>)}
            </SelectField>
          </ActionForm>
        </section>

        <section className="card" aria-labelledby="h-kategorien">
          <h2 id="h-kategorien" className="card__title">Kategorien</h2>
          <ul className="list">
            {categories.map((c) => (
              <li key={c.id} className="list__row">
                <span style={{ display: "flex", flexDirection: "column" }}>
                  <span style={{ fontWeight: 600, fontSize: 14 }}>{c.name}</span>
                  <span className="muted" style={{ fontSize: 12 }}>{catCount.get(c.id) ?? 0} Geräte</span>
                </span>
                {!catCount.get(c.id) && (
                  <ActionForm action={deleteCategory} submitLabel="Löschen" pendingLabel="…" variant="danger">
                    <input type="hidden" name="category_id" value={c.id} />
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
          <h3 style={{ margin: "8px 0 0", fontSize: 15 }}>Neue Kategorie</h3>
          <ActionForm action={saveCategory} submitLabel="Kategorie anlegen">
            <Field label="Name" name="name" required maxLength={60} />
          </ActionForm>
        </section>
      </div>
    </>
  );
}
