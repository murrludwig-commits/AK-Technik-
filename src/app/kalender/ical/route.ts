import { NextResponse, type NextRequest } from "next/server";
import { can, getCurrentUser } from "@/lib/auth";
import { CALENDARS, icsDate, icsEscape, isCalendarKey } from "@/lib/calendar";
import { createClient } from "@/lib/supabase/server";
import { addDays, berlinDay } from "@/lib/time";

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

  const calName = new Map<string, string>(CALENDARS.map((c) => [c.key, c.name]));
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//AK Technik Center//DE", "CALSCALE:GREGORIAN", "X-WR-CALNAME:AK Technik"];
  const stamp = icsDate(new Date().toISOString());
  for (const e of events ?? []) {
    lines.push("BEGIN:VEVENT", `UID:${e.id}@ak-technik-center`, `DTSTAMP:${stamp}`);
    if (e.all_day) {
      lines.push(`DTSTART;VALUE=DATE:${berlinDay(new Date(e.starts_at)).replace(/-/g, "")}`);
      lines.push(`DTEND;VALUE=DATE:${addDays(berlinDay(new Date(new Date(e.ends_at).getTime() - 1)), 1).replace(/-/g, "")}`);
    } else {
      lines.push(`DTSTART:${icsDate(e.starts_at)}`, `DTEND:${icsDate(e.ends_at)}`);
    }
    lines.push(`SUMMARY:${icsEscape(e.title)}`, `CATEGORIES:${icsEscape(calName.get(e.calendar_key) ?? "")}`);
    if (e.location) lines.push(`LOCATION:${icsEscape(e.location)}`);
    if (e.description) lines.push(`DESCRIPTION:${icsEscape(e.description)}`);
    if (e.cancelled) lines.push("STATUS:CANCELLED");
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return new NextResponse(lines.join("\r\n") + "\r\n", {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="ak-technik-kalender.ics"`,
      "Cache-Control": "no-store",
    },
  });
}
