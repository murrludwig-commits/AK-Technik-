import { NextResponse, type NextRequest } from "next/server";
import { can, getCurrentUser } from "@/lib/auth";
import { CALENDARS, buildIcs, isCalendarKey } from "@/lib/calendar";
import { createClient } from "@/lib/supabase/server";

/** Kalender als .ics-Datei (Import in Outlook, Google, Apple Kalender). */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user || (!user.isOwner && user.profile.status !== "active") || !can(user, "calendar.view")) {
    return new NextResponse("Keine Berechtigung", { status: 403 });
  }
  const keys = (request.nextUrl.searchParams.get("kal") ?? "").split(",").filter(isCalendarKey);
  const active = keys.length ? keys : CALENDARS.map((c) => c.key);
  const supabase = await createClient();
  const from = new Date(Date.now() - 60 * 86_400_000).toISOString();
  const { data: events, error } = await supabase
    .from("events")
    .select("id, calendar_key, title, description, location, starts_at, ends_at, all_day, cancelled, updated_at")
    .in("calendar_key", active)
    .gte("ends_at", from)
    .order("starts_at")
    .limit(5000);
  if (error) return new NextResponse("Export fehlgeschlagen", { status: 500 });

  return new NextResponse(buildIcs(events ?? []), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="ak-technik-kalender.ics"`,
      "Cache-Control": "no-store",
    },
  });
}
