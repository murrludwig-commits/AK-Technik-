import type { Metadata } from "next";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { CheckResultView, type CheckResult } from "@/components/badge/CheckResultView";
import { can, requireUser } from "@/lib/auth";
import { BADGE_CODE } from "@/lib/badge";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Prüfergebnis", robots: { index: false } };

export default function ResultPage({ params }: { params: Promise<{ token: string }> }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Result params={params} />
    </Suspense>
  );
}

async function Result({ params }: { params: Promise<{ token: string }> }) {
  const user = await requireUser();
  if (!can(user, "badges.manage")) return <NoAccess permission="badges.manage" />;
  const { token } = await params;
  let r: CheckResult = { valid: false, reason: "Ungültiger Code." };
  if (BADGE_CODE.test(token)) {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("check_badge", { p_token: token });
    r = error ? { valid: false, reason: `Prüfung fehlgeschlagen: ${error.message}` } : (data as CheckResult);
  }
  return <CheckResultView r={r} />;
}
