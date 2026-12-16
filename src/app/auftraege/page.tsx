import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { PriorityChip, StatusChip } from "@/components/orders/Badges";
import { can, requireUser } from "@/lib/auth";
import { CLOSED_STATUS, ORDER_STATUS, isOrderStatus, statusLabel } from "@/lib/orders";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Aufträge" };

type Search = Promise<{ q?: string; status?: string; art?: string; ansicht?: string }>;

const dtFmt = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

export default function OrdersPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Orders searchParams={searchParams} />
    </Suspense>
  );
}

/** Jetzt (ISO) – als Funktion, damit es beim Abruf bestimmt wird. */
function nowIso(): string {
  return new Date().toISOString();
}

async function Orders({ searchParams }: { searchParams: Search }) {
  const user = await requireUser();
  const { q = "", status = "", art = "", ansicht = "kommend" } = await searchParams;
  const supabase = await createClient();

  let query = supabase
    .from("orders")
    .select("id, order_number, title, status, custom_status_id, priority, location, starts_at, ends_at, lead_id, type_id, order_members(user_id)")
    .limit(300);
  if (ansicht === "archiv") query = query.in("status", [...CLOSED_STATUS]).order("starts_at", { ascending: false });
  else if (ansicht === "alle") query = query.order("starts_at", { ascending: false });
  else query = query.not("status", "in", `(${CLOSED_STATUS.join(",")})`).gte("ends_at", nowIso()).order("starts_at");
  const term = q.replace(/[,()*%\\]/g, " ").trim().slice(0, 60);
  if (term) query = query.or(`title.ilike.*${term}*,order_number.ilike.*${term}*,location.ilike.*${term}*,client.ilike.*${term}*`);
  if (isOrderStatus(status)) query = query.eq("status", status);
  if (/^[0-9a-f-]{36}$/.test(art)) query = query.eq("type_id", art);

  const [{ data: rows, error }, { data: types }, { data: leads }] = await Promise.all([
    query,
    supabase.from("order_types").select("id, name").order("sort"),
    supabase.rpc("active_members"),
  ]);
  let orders = rows ?? [];
  if (ansicht === "meine") orders = orders.filter((o) => o.lead_id === user.id || (o.order_members as { user_id: string }[]).some((m) => m.user_id === user.id));
  const leadName = new Map(((leads ?? []) as { id: string; name: string }[]).map((m) => [m.id, m.name]));
  const typeName = new Map((types ?? []).map((t) => [t.id, t.name]));
  const views = [["kommend", "Anstehend"], ["meine", "Meine"], ["alle", "Alle"], ["archiv", "Abgeschlossen"]];

  if (!can(user, "orders.view") && !can(user, "orders.create") && orders.length === 0 && ansicht !== "meine") {
    return <NoAccess permission="orders.view" />;
  }

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>Auftrags- und Veranstaltungsverwaltung</p>
          <h1 className="page-title">Aufträge</h1>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Link href="/kalender" className="btn">Kalender</Link>
          {can(user, "orders.create") && <Link href="/auftraege/neu" className="btn btn--primary">+ Neuer Auftrag</Link>}
        </div>
      </header>

      <nav aria-label="Ansicht" className="tabs">
        {views.map(([k, l]) => (
          <Link key={k} href={`/auftraege?ansicht=${k}`} aria-current={ansicht === k ? "page" : undefined}>{l}</Link>
        ))}
      </nav>

      <form className="toolbar" role="search" aria-label="Aufträge filtern">
        <input type="hidden" name="ansicht" value={ansicht} />
        <div className="field" style={{ flex: "2 1 220px" }}>
          <label htmlFor="q">Suche</label>
          <input id="q" name="q" type="search" defaultValue={q} placeholder="Titel, Nummer, Ort, Auftraggeber" />
        </div>
        <div className="field" style={{ flex: "1 1 150px" }}>
          <label htmlFor="status">Status</label>
          <select id="status" name="status" defaultValue={status}>
            <option value="">Alle</option>
            {ORDER_STATUS.map((s) => <option key={s.key} value={s.key}>{statusLabel(s.key)}</option>)}
          </select>
        </div>
        <div className="field" style={{ flex: "1 1 150px" }}>
          <label htmlFor="art">Auftragsart</label>
          <select id="art" name="art" defaultValue={art}>
            <option value="">Alle</option>
            {(types ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </div>
        <button type="submit" className="btn">Filtern</button>
      </form>

      {error && <p className="notice notice--error">Aufträge konnten nicht geladen werden: {error.message}</p>}

      <div className="table-wrap">
        <table className="table table--fit">
          <caption className="sr-only">{orders.length} Aufträge</caption>
          <thead>
            <tr>
              <th scope="col" style={{ width: "32%" }}>Auftrag</th>
              <th scope="col" style={{ width: "20%" }}>Termin</th>
              <th scope="col" className="hide-mobile" style={{ width: "16%" }}>Ort</th>
              <th scope="col" className="hide-mobile" style={{ width: "14%" }}>Verantwortlich</th>
              <th scope="col" style={{ width: "18%" }}>Status</th>
            </tr>
          </thead>
          <tbody>
            {orders.length === 0 && <tr><td colSpan={5} className="muted">Keine Aufträge in dieser Ansicht.</td></tr>}
            {orders.map((o) => (
              <tr key={o.id}>
                <th scope="row">
                  <Link href={`/auftraege/${o.id}`}>{o.title}</Link>
                  <div className="muted" style={{ fontSize: 12, fontWeight: 400 }}>
                    {o.order_number}{o.type_id && typeName.get(o.type_id) ? ` · ${typeName.get(o.type_id)}` : ""}
                  </div>
                </th>
                <td>{dtFmt.format(new Date(o.starts_at))}</td>
                <td className="hide-mobile">{o.location ?? "–"}</td>
                <td className="hide-mobile">{(o.lead_id && leadName.get(o.lead_id)) ?? "–"}</td>
                <td>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <StatusChip status={o.status} customId={o.custom_status_id} />
                    {(o.priority === "hoch" || o.priority === "dringend") && <PriorityChip priority={o.priority} />}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
