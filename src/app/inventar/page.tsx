import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { PrintButton } from "@/components/PrintButton";
import { ConditionBadge } from "@/components/inventory/ConditionBadge";
import { can, requireUser } from "@/lib/auth";
import { CONDITIONS, formatEuro, isCondition } from "@/lib/inventory";
import { loadMasterData } from "@/lib/inventory-data";
import { createClient } from "@/lib/supabase/server";
import { InventarTabs } from "./InventarTabs";

export const metadata: Metadata = { title: "Inventar" };

type Search = Promise<{ q?: string; kategorie?: string; ort?: string; zustand?: string; ansicht?: string }>;

export default function InventoryPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Inventory searchParams={searchParams} />
    </Suspense>
  );
}

interface Overview {
  geraete: number;
  stueck: number;
  wert: number;
  defekt: number;
  vermisst: number;
  ausgeliehen: number;
  ueberfaellig: number;
  unter_mindestbestand: number;
}

const SPECIAL_VIEWS: Record<string, string> = {
  defekt: "Defekte und beschädigte Geräte",
  vermisst: "Vermisste Geräte",
  ausgeliehen: "Ausgeliehene Geräte",
  mindestbestand: "Unter Mindestbestand",
  archiv: "Archivierte Geräte",
};

async function Inventory({ searchParams }: { searchParams: Search }) {
  const user = await requireUser();
  if (!can(user, "inventory.view")) return <NoAccess permission="inventory.view" />;
  const { q = "", kategorie = "", ort = "", zustand = "", ansicht = "" } = await searchParams;

  const supabase = await createClient();
  const { categories, locations } = await loadMasterData();
  const locPath = new Map(locations.map((l) => [l.id, l.path]));

  let query = supabase
    .from("items")
    .select("id, name, inventory_number, manufacturer, model, condition, quantity, min_stock, current_value, category_id, location_id, archived_at")
    .order("name")
    .limit(500);

  query = ansicht === "archiv" ? query.not("archived_at", "is", null) : query.is("archived_at", null);
  const term = q.replace(/[,()*%\\]/g, " ").trim().slice(0, 60);
  if (term) query = query.or(`name.ilike.*${term}*,inventory_number.ilike.*${term}*,manufacturer.ilike.*${term}*,model.ilike.*${term}*,serial_number.ilike.*${term}*`);
  if (/^[0-9a-f-]{36}$/.test(kategorie)) query = query.eq("category_id", kategorie);
  if (/^[0-9a-f-]{36}$/.test(ort)) {
    // Ort inklusive aller Unterorte
    const ids = locations.filter((l) => l.id === ort || l.path.startsWith(`${locPath.get(ort)} › `)).map((l) => l.id);
    query = query.in("location_id", ids);
  }
  if (isCondition(zustand)) query = query.eq("condition", zustand);
  if (ansicht === "defekt") query = query.in("condition", ["beschaedigt", "defekt", "in_reparatur"]);
  if (ansicht === "vermisst") query = query.eq("condition", "vermisst");

  const [{ data: rows, error }, { data: overview }, { data: openLoans }] = await Promise.all([
    query,
    supabase.rpc("inventory_overview"),
    supabase.from("loans").select("item_id, quantity").is("returned_at", null),
  ]);
  const loaned = new Map<string, number>();
  for (const l of openLoans ?? []) loaned.set(l.item_id, (loaned.get(l.item_id) ?? 0) + l.quantity);

  let items = rows ?? [];
  if (ansicht === "ausgeliehen") items = items.filter((i) => loaned.has(i.id));
  if (ansicht === "mindestbestand") items = items.filter((i) => i.min_stock !== null && i.quantity < i.min_stock);

  const ov = (overview ?? {}) as Partial<Overview>;
  const catName = new Map(categories.map((c) => [c.id, c.name]));
  const filtered = Boolean(term || kategorie || ort || zustand || ansicht);
  const exportQuery = new URLSearchParams({ q, kategorie, ort, zustand, ansicht }).toString();

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>Inventar- und Lagerverwaltung</p>
          <h1 className="page-title">{SPECIAL_VIEWS[ansicht] ?? "Inventar"}</h1>
        </div>
        <div className="no-print" style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <a className="btn" href={`/inventar/export?${exportQuery}`}>Export (Excel/CSV)</a>
          <PrintButton />
          {can(user, "inventory.edit") && (
            <Link href="/inventar/neu" className="btn btn--primary">+ Gerät hinzufügen</Link>
          )}
        </div>
      </header>
      <InventarTabs user={user} current="liste" />

      <section className="kpis no-print" aria-label="Kennzahlen">
        <Link className="kpi" href="/inventar"><span className="kpi__label">Geräte (Stück)</span><span className="kpi__value">{ov.geraete ?? 0}<span className="muted" style={{ fontSize: 16 }}> ({ov.stueck ?? 0})</span></span></Link>
        <div className="kpi"><span className="kpi__label">Inventarwert</span><span className="kpi__value">{formatEuro(ov.wert ?? 0)}</span></div>
        <Link className="kpi" href="/inventar?ansicht=ausgeliehen"><span className="kpi__label">Ausgeliehen{ov.ueberfaellig ? ` · ${ov.ueberfaellig} überfällig` : ""}</span><span className="kpi__value">{ov.ausgeliehen ?? 0}</span></Link>
        <Link className={`kpi${ov.defekt ? " kpi--warn" : ""}`} href="/inventar?ansicht=defekt"><span className="kpi__label">Defekt / Reparatur</span><span className="kpi__value">{ov.defekt ?? 0}</span></Link>
        <Link className={`kpi${ov.vermisst ? " kpi--error" : ""}`} href="/inventar?ansicht=vermisst"><span className="kpi__label">Vermisst</span><span className="kpi__value">{ov.vermisst ?? 0}</span></Link>
        <Link className={`kpi${ov.unter_mindestbestand ? " kpi--warn" : ""}`} href="/inventar?ansicht=mindestbestand"><span className="kpi__label">Unter Mindestbestand</span><span className="kpi__value">{ov.unter_mindestbestand ?? 0}</span></Link>
      </section>

      <form className="toolbar no-print" role="search" aria-label="Inventar filtern">
        <div className="field" style={{ flex: "2 1 220px" }}>
          <label htmlFor="q">Suche</label>
          <input id="q" name="q" type="search" defaultValue={q} placeholder="Name, Inventar-Nr., Hersteller, Seriennr." />
        </div>
        <div className="field" style={{ flex: "1 1 150px" }}>
          <label htmlFor="kategorie">Kategorie</label>
          <select id="kategorie" name="kategorie" defaultValue={kategorie}>
            <option value="">Alle</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="field" style={{ flex: "1 1 150px" }}>
          <label htmlFor="ort">Lagerort</label>
          <select id="ort" name="ort" defaultValue={ort}>
            <option value="">Alle</option>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.path}</option>)}
          </select>
        </div>
        <div className="field" style={{ flex: "1 1 130px" }}>
          <label htmlFor="zustand">Zustand</label>
          <select id="zustand" name="zustand" defaultValue={zustand}>
            <option value="">Alle</option>
            {CONDITIONS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </select>
        </div>
        <button type="submit" className="btn">Filtern</button>
        {filtered && <Link href="/inventar" className="btn">Zurücksetzen</Link>}
      </form>

      {error && <p className="notice notice--error">Inventar konnte nicht geladen werden: {error.message}</p>}

      <div className="table-wrap">
        <table className="table">
          <caption className="sr-only">{items.length} Geräte</caption>
          <thead>
            <tr>
              <th scope="col" style={{ width: "30%" }}>Gerät</th>
              <th scope="col" style={{ width: "14%" }}>Inventar-Nr.</th>
              <th scope="col" style={{ width: "15%" }}>Kategorie</th>
              <th scope="col" style={{ width: "19%" }}>Lagerort</th>
              <th scope="col" style={{ width: "10%" }}>Bestand</th>
              <th scope="col" style={{ width: "12%" }}>Zustand</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 && (
              <tr><td colSpan={6} className="muted">{filtered ? "Keine Geräte gefunden." : "Noch keine Geräte erfasst."}</td></tr>
            )}
            {items.map((i) => {
              const out = loaned.get(i.id) ?? 0;
              const low = i.min_stock !== null && i.quantity < i.min_stock;
              return (
                <tr key={i.id}>
                  <th scope="row">
                    <Link href={`/inventar/${i.id}`}>{i.name}</Link>
                    {(i.manufacturer || i.model) && (
                      <div className="muted" style={{ fontSize: 12, fontWeight: 400 }}>{[i.manufacturer, i.model].filter(Boolean).join(" · ")}</div>
                    )}
                  </th>
                  <td className="muted">{i.inventory_number}</td>
                  <td>{(i.category_id && catName.get(i.category_id)) ?? "–"}</td>
                  <td>{(i.location_id && locPath.get(i.location_id)) ?? "–"}</td>
                  <td>
                    <span style={low ? { color: "var(--warn-fg)", fontWeight: 600 } : undefined}>{i.quantity}</span>
                    {out > 0 && <div className="muted" style={{ fontSize: 12 }}>{out} ausgeliehen</div>}
                  </td>
                  <td><ConditionBadge condition={i.condition} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="no-print" style={{ margin: 0, fontSize: 13 }}>
        <Link href={ansicht === "archiv" ? "/inventar" : "/inventar?ansicht=archiv"}>{ansicht === "archiv" ? "Zurück zum aktiven Inventar" : "Archivierte Geräte anzeigen"}</Link>
      </p>
    </>
  );
}
