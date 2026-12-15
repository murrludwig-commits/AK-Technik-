import type { Metadata } from "next";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { CheckResultView, type CheckResult } from "@/components/badge/CheckResultView";
import { can, requireUser } from "@/lib/auth";
import { normalizeBadgeNumber } from "@/lib/badge";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Prüfergebnis", robots: { index: false } };

export default function NumberResultPage({ params }: { params: Promise<{ nummer: string }> }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Result params={params} />
    </Suspense>
  );
}

async function Result({ params }: { params: Promise<{ nummer: string }> }) {
  const user = await requireUser();
  if (!can(user, "badges.manage")) return <NoAccess permission="badges.manage" />;
  const n = normalizeBadgeNumber(decodeURIComponent((await params).nummer));
  let r: CheckResult = { valid: false, reason: "Ungültige Nummer.", method: "manuell" };
  if (n) {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("check_badge_number", { p_number: n });
    r = error ? { valid: false, reason: `Prüfung fehlgeschlagen: ${error.message}` } : (data as CheckResult);
  }
  return <CheckResultView r={r} />;
}
