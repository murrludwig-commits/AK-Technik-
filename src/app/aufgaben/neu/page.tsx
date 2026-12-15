import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { Field } from "@/components/form/Field";
import { TaskForm } from "@/components/tasks/TaskForm";
import { can, requireUser } from "@/lib/auth";
import { createTaskType } from "../actions";
import { loadTaskFormOptions } from "../formData";

export const metadata: Metadata = { title: "Neue Aufgabe" };

type Search = Promise<{ auftrag?: string }>;

export default function NewTaskPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewTask searchParams={searchParams} />
    </Suspense>
  );
}

async function NewTask({ searchParams }: { searchParams: Search }) {
  const user = await requireUser();
  if (!can(user, "tasks.manage")) return <NoAccess permission="tasks.manage" />;
  const { auftrag } = await searchParams;
  const opts = await loadTaskFormOptions();
  const orderId = auftrag && opts.orders.some((o) => o.id === auftrag) ? auftrag : null;
  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/aufgaben">Aufgaben</Link></p>
          <h1 className="page-title">Neue Aufgabe</h1>
        </div>
      </header>
      <section className="card">
        <TaskForm task={{ order_id: orderId }} {...opts} />
      </section>
      <section className="card" aria-labelledby="h-type">
        <h2 id="h-type" className="card__title">Eigenen Aufgabentyp anlegen</h2>
        <ActionForm action={createTaskType} submitLabel="Typ anlegen" variant="secondary">
          <Field label="Name" name="name" required minLength={2} maxLength={60} />
        </ActionForm>
      </section>
    </>
  );
}
