import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { Field } from "@/components/form/Field";
import { OrderForm } from "@/components/orders/OrderForm";
import { can, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createOrderType } from "../actions";

export const metadata: Metadata = { title: "Neuer Auftrag" };

export default function NewOrderPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewOrder />
    </Suspense>
  );
}

async function NewOrder() {
  const user = await requireUser();
  if (!can(user, "orders.create")) return <NoAccess permission="orders.create" />;
  const supabase = await createClient();
  const [{ data: types }, { data: members }] = await Promise.all([
    supabase.from("order_types").select("id, name").order("sort"),
    supabase.rpc("active_members"),
  ]);
  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/auftraege">Aufträge</Link></p>
          <h1 className="page-title">Neuer Auftrag</h1>
        </div>
        {can(user, "templates.use") && <Link href="/vorlagen?verwendung=auftrag" className="btn">Aus Vorlage anlegen</Link>}
      </header>
      <p className="muted" style={{ margin: 0, fontSize: 14 }}>
        Auftragsnummer und Kalendereinträge werden automatisch erstellt. Team, Geräte und Checkliste fügst du danach auf der Auftragsseite hinzu.
      </p>
      <section className="card"><OrderForm types={types ?? []} members={(members ?? []) as { id: string; name: string }[]} /></section>
      {can(user, "orders.edit") && (
        <section className="card" aria-labelledby="h-art">
          <h2 id="h-art" className="card__title">Neue Auftragsart</h2>
          <ActionForm action={createOrderType} submitLabel="Auftragsart anlegen" variant="secondary">
            <Field label="Name" name="name" required minLength={2} maxLength={60} hint="Danach Seite neu laden, um sie oben auszuwählen" />
          </ActionForm>
        </section>
      )}
    </>
  );
}
