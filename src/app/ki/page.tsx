import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AkInfoChat } from "@/components/ai/AkInfoChat";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { can, requireUser } from "@/lib/auth";
import type { AiStatus } from "@/lib/ai/types";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "AK Info" };

export default function AiPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Ai />
    </Suspense>
  );
}

async function Ai() {
  const user = await requireUser();
  if (!can(user, "ai.use")) return <NoAccess permission="ai.use" />;
  const supabase = await createClient();
  const { data } = await supabase.rpc("ai_status");
  const status = data as AiStatus;
  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>KI-Assistent</p>
          <h1 className="page-title">{status.name}</h1>
        </div>
        {can(user, "ai.manage") && <Link href="/ki/einstellungen" className="btn">KI-Einstellungen</Link>}
      </header>
      <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
        {status.name} sieht nur, was du auch sehen darfst. Änderungen schlägt {status.name} nur vor – ausgeführt wird erst nach deiner Bestätigung, und alles wird protokolliert.
      </p>
      <AkInfoChat initialStatus={status} name={status.name} isManager={can(user, "ai.manage")} />
    </>
  );
}
