import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { TemplateForm } from "@/components/templates/TemplateForm";
import { can, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { isTemplateKind, type TemplateContent } from "@/lib/templates";

export const metadata: Metadata = { title: "Vorlage bearbeiten" };

export default function EditTemplatePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <EditTemplate params={params} />
    </Suspense>
  );
}

async function EditTemplate({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, "templates.use")) return <NoAccess permission="templates.use" />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createClient();
  const { data: t } = await supabase.from("templates").select("*, type:template_types(id, label, kind)").eq("id", id).maybeSingle();
  if (!t || !t.type || !isTemplateKind(t.type.kind)) notFound();
  const approver = can(user, "templates.approve");
  const own = t.owner_id === user.id;
  const canEdit = t.scope === "privat" ? own : approver || (own && can(user, "templates.manage"));
  if (!canEdit) return <NoAccess permission={t.scope === "gemeinsam" ? "templates.manage" : "templates.use"} />;
  if (t.archived_at) return <p className="notice notice--info">Archivierte Vorlagen bitte zuerst <Link href={`/vorlagen/${id}`}>wiederherstellen</Link>.</p>;

  const kind = t.type.kind;
  const [{ data: orderTypes }, { data: items }] = await Promise.all([
    kind === "auftrag" ? supabase.from("order_types").select("id, name").order("sort") : Promise.resolve({ data: [] }),
    kind === "auftrag" && can(user, "inventory.view")
      ? supabase.from("items").select("id, name, inventory_number, quantity").is("archived_at", null).order("name").limit(1000)
      : Promise.resolve({ data: [] }),
  ]);

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/vorlagen">Vorlagen</Link> / <Link href={`/vorlagen/${id}`}>{t.title}</Link> / Bearbeiten</p>
          <h1 className="page-title">{t.type.label} bearbeiten</h1>
        </div>
      </header>
      <section className="card">
        <TemplateForm kind={kind} approver={approver} canShared={false} orderTypes={orderTypes ?? []} items={items ?? []}
          existing={{ id: t.id, title: t.title, description: t.description, scope: t.scope, content: t.content as TemplateContent }} />
      </section>
    </>
  );
}
