import { NextResponse, type NextRequest } from "next/server";
import { buildIcs } from "@/lib/calendar";
import { createClient } from "@/lib/supabase/server";

/**
 * Persönliches Kalender-Abo (ohne Anmeldung, für Handy-Kalender).
 * Der geheime Link ersetzt die Anmeldung; die Datenbank prüft das Token
 * und zeigt nur, was die Person auch in der App sehen darf.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token: raw } = await params;
  const token = raw.replace(/\.ics$/i, "").toLowerCase();
  if (!/^[0-9a-f]{48}$/.test(token)) return new NextResponse("Unbekannter Abo-Link", { status: 404 });
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("calendar_feed_events", { p_token: token });
  if (error) return new NextResponse("Kalender nicht verfügbar", { status: 500 });
  return new NextResponse(buildIcs(data ?? [], { name: "AK Technik", refreshHours: 1 }), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `inline; filename="ak-technik.ics"`,
      "Cache-Control": "private, max-age=300",
      "X-Robots-Tag": "noindex",
    },
  });
}
