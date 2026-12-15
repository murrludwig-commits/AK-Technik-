import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { TemplateForm } from "@/components/templates/TemplateForm";
import { can, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { TEMPLATE_KINDS, isTemplateKind } from "@/lib/templates";

export const metadata: Metadata = { title: "Neue Vorlage" };

type Search = Promise<{ art?: string }>;

export default function NewTemplatePage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewTemplate searchParams={searchParams} />
    </Suspense>
  );
}

async function NewTemplate({ searchParams }: { searchParams: Search }) {
  const user = await requireUser();
  if (!can(user, "templates.use")) return <NoAccess permission="templates.use" />;
  const { art = "" } = await searchParams;
  const supabase = await createClient();
  const { data: types } = await supabase.from("template_types").select("id, label, kind").order("sort");
  const type = (types ?? []).find((t) => t.id === art);

  if (!type || !isTemplateKind(type.kind)) {
    return (
      <>
        <header className="page-header">
          <div>
            <p className="eyebrow" style={{ margin: 0 }}><Link href="/vorlagen">Vorlagen</Link> / Neu</p>
            <h1 className="page-title">Welche Art von Vorlage?</h1>
          </div>
        </header>
        <ul className="tpl-list" aria-label="Vorlagenarten">
          {(types ?? []).map((t) => (
            <li key={t.id} className="tpl-card">
              <div className="tpl-card__main">
                <Link href={`/vorlagen/neu?art=${t.id}`} className="tpl-card__title">{t.label}</Link>
                <span className="muted" style={{ fontSize: 14 }}>{TEMPLATE_KINDS.find((k) => k.key === t.kind)?.hint}</span>
              </div>
            </li>
          ))}
        </ul>
      </>
    );
  }

  const kind = type.kind;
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
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/vorlagen">Vorlagen</Link> / <Link href="/vorlagen/neu">Neu</Link> / {type.label}</p>
          <h1 className="page-title">Neue {type.label}</h1>
        </div>
      </header>
      <section className="card">
        <TemplateForm kind={kind} typeId={type.id} canShared={can(user, "templates.manage") || can(user, "templates.approve")}
          approver={can(user, "templates.approve")} orderTypes={orderTypes ?? []} items={items ?? []} />
      </section>
    </>
  );
}
