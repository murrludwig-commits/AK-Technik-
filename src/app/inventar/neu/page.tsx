import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ItemForm } from "@/components/inventory/ItemForm";
import { can, requireUser } from "@/lib/auth";
import { loadMasterData } from "@/lib/inventory-data";

export const metadata: Metadata = { title: "Gerät hinzufügen" };

export default function NewItemPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewItem />
    </Suspense>
  );
}

async function NewItem() {
  const user = await requireUser();
  if (!can(user, "inventory.edit")) return <NoAccess permission="inventory.edit" />;
  const { categories, locations } = await loadMasterData();
  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/inventar">Inventar</Link></p>
          <h1 className="page-title">Gerät hinzufügen</h1>
        </div>
      </header>
      <p className="muted" style={{ margin: 0, fontSize: 14 }}>Inventarnummer und QR-Kennung werden automatisch vergeben.</p>
      <section className="card"><ItemForm categories={categories} locations={locations} /></section>
    </>
  );
}
