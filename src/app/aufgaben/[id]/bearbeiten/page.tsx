import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { TaskForm } from "@/components/tasks/TaskForm";
import { can, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadTaskFormOptions } from "../../formData";

export const metadata: Metadata = { title: "Aufgabe bearbeiten" };

export default function EditTaskPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <EditTask params={params} />
    </Suspense>
  );
}

async function EditTask({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, "tasks.manage")) return <NoAccess permission="tasks.manage" />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createClient();
  const [{ data: task }, { data: assignees }, opts] = await Promise.all([
    supabase.from("tasks").select("*").eq("id", id).maybeSingle(),
    supabase.from("task_assignees").select("user_id").eq("task_id", id),
    loadTaskFormOptions(),
  ]);
  if (!task) notFound();
  // Ein bereits abgeschlossener Auftrag soll im Formular sichtbar bleiben.
  if (task.order_id && !opts.orders.some((o) => o.id === task.order_id)) {
    const { data: o } = await supabase.from("orders").select("id, title, order_number").eq("id", task.order_id).maybeSingle();
    if (o) opts.orders.push({ id: o.id, name: `${o.order_number} · ${o.title}` });
  }
  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/aufgaben">Aufgaben</Link> / <Link href={`/aufgaben/${task.id}`}>{task.task_number}</Link></p>
          <h1 className="page-title">{task.title} bearbeiten</h1>
        </div>
      </header>
      <section className="card">
        <TaskForm task={task} assignees={(assignees ?? []).map((a) => a.user_id)} {...opts} />
      </section>
    </>
  );
}
