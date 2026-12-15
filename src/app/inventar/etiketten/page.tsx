import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { PrintButton } from "@/components/PrintButton";
import { can, requireUser } from "@/lib/auth";
import { tagPath } from "@/lib/inventory";
import { requestOrigin } from "@/lib/origin";
import { qrSvg } from "@/lib/qr";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Etiketten" };

type Search = Promise<{ ids?: string; alle?: string }>;

export default function LabelsPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Labels searchParams={searchParams} />
    </Suspense>
  );
}

/** Druckbogen mit QR-Etiketten (z. B. zum Aufkleben auf Geräte und Kisten). */
async function Labels({ searchParams }: { searchParams: Search }) {
  const user = await requireUser();
  if (!can(user, "inventory.view")) return <NoAccess permission="inventory.view" />;
  const { ids = "", alle = "" } = await searchParams;
  const list = ids.split(",").filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 200);

  const supabase = await createClient();
  let query = supabase.from("items").select("id, name, inventory_number, tag_code").is("archived_at", null).order("name").limit(200);
  if (alle !== "1") query = query.in("id", list.length ? list : ["00000000-0000-0000-0000-000000000000"]);
  const { data: items } = await query;
  const origin = await requestOrigin();
  const labels = await Promise.all((items ?? []).map(async (i) => ({ ...i, svg: await qrSvg(`${origin}${tagPath(i.tag_code)}`, 120) })));

  return (
    <>
      <header className="page-header no-print">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/inventar">Inventar</Link></p>
          <h1 className="page-title">Etiketten ({labels.length})</h1>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {alle !== "1" && <Link className="btn" href="/inventar/etiketten?alle=1">Alle Geräte</Link>}
          <PrintButton label="Etiketten drucken" />
        </div>
      </header>
      {labels.length === 0 && <p className="muted">Keine Geräte ausgewählt.</p>}
      <div className="labels">
        {labels.map((l) => (
          <div key={l.id} className="label">
            <div className="label__qr" role="img" aria-label={`QR-Code ${l.inventory_number}`} dangerouslySetInnerHTML={{ __html: l.svg }} />
            <div className="label__text">
              <strong>{l.name}</strong>
              <span>{l.inventory_number}</span>
              <span>AK Technik</span>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
