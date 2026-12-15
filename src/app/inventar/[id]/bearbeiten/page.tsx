import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ItemForm } from "@/components/inventory/ItemForm";
import { can, requireUser } from "@/lib/auth";
import { loadMasterData } from "@/lib/inventory-data";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Gerät bearbeiten" };

export default function EditItemPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <EditItem params={params} />
    </Suspense>
  );
}

async function EditItem({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, "inventory.edit")) return <NoAccess permission="inventory.edit" />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createClient();
  const [{ data: item }, { categories, locations }] = await Promise.all([
    supabase.from("items").select("*").eq("id", id).maybeSingle(),
    loadMasterData(),
  ]);
  if (!item) notFound();
  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/inventar">Inventar</Link> / <Link href={`/inventar/${item.id}`}>{item.inventory_number}</Link></p>
          <h1 className="page-title">{item.name} bearbeiten</h1>
        </div>
      </header>
      <section className="card"><ItemForm item={item} categories={categories} locations={locations} /></section>
    </>
  );
}
