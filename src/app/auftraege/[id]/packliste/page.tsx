import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { can, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PackScanner } from "./PackScanner";

export const metadata: Metadata = { title: "Packliste scannen" };

export default function PackPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Pack params={params} />
    </Suspense>
  );
}

async function Pack({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createClient();
  const { data: order } = await supabase.from("orders").select("id, title, order_number, status, lead_id").eq("id", id).maybeSingle();
  if (!order) return can(user, "orders.view") ? notFound() : <NoAccess permission="orders.view" />;
  const { data: member } = await supabase.from("order_members").select("user_id").eq("order_id", id).eq("user_id", user.id).maybeSingle();
  if (!(can(user, "orders.edit") || order.lead_id === user.id || member)) return <NoAccess permission="orders.edit" />;

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>
            <Link href="/auftraege">Aufträge</Link> / <Link href={`/auftraege/${order.id}#h-geraete`}>{order.order_number}</Link>
          </p>
          <h1 className="page-title">Packliste: {order.title}</h1>
        </div>
        <Link className="btn" href={`/auftraege/${order.id}#h-geraete`}>Zur Packliste</Link>
      </header>
      {order.status === "abgebrochen" ? (
        <p className="notice notice--warn">Dieser Auftrag ist abgesagt.</p>
      ) : (
        <PackScanner orderId={order.id} />
      )}
    </>
  );
}
