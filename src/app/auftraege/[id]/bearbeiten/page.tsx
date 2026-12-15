import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { OrderForm } from "@/components/orders/OrderForm";
import { can, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Auftrag bearbeiten" };

export default function EditOrderPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <EditOrder params={params} />
    </Suspense>
  );
}

async function EditOrder({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, "orders.edit")) return <NoAccess permission="orders.edit" />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createClient();
  const [{ data: order }, { data: types }, { data: members }] = await Promise.all([
    supabase.from("orders").select("*").eq("id", id).maybeSingle(),
    supabase.from("order_types").select("id, name").order("sort"),
    supabase.rpc("active_members"),
  ]);
  if (!order) notFound();
  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/auftraege">Aufträge</Link> / <Link href={`/auftraege/${order.id}`}>{order.order_number}</Link></p>
          <h1 className="page-title">{order.title} bearbeiten</h1>
        </div>
      </header>
      <section className="card"><OrderForm order={order} types={types ?? []} members={(members ?? []) as { id: string; name: string }[]} /></section>
    </>
  );
}
