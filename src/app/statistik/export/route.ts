import { NextResponse, type NextRequest } from "next/server";
import { can, getCurrentUser } from "@/lib/auth";
import { statsCsv } from "@/lib/stats";
import { loadStats } from "@/lib/stats-data";

/** Statistik-Export als CSV (Semikolon, UTF-8 mit BOM → öffnet direkt in Excel). */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user || (!user.isOwner && user.profile.status !== "active") || !can(user, "stats.view")) {
    return new NextResponse("Keine Berechtigung", { status: 403 });
  }
  const sp = request.nextUrl.searchParams;
  const { period, stats, error } = await loadStats(sp.get("zeitraum") ?? undefined, sp.get("von") ?? undefined, sp.get("bis") ?? undefined);
  if (error || !stats) return new NextResponse("Export fehlgeschlagen", { status: 500 });
  return new NextResponse(statsCsv(stats), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="statistik-${period.von}-bis-${period.bis}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
