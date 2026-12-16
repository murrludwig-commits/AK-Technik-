import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/** Eigene Daten als JSON-Datei (Auskunft nach Art. 15 DSGVO). Jede Person bekommt nur ihre eigenen Daten. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return new NextResponse("Nicht angemeldet", { status: 401 });
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_data_export");
  if (error || !data) return new NextResponse("Export fehlgeschlagen", { status: 500 });
  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="meine-daten-ak-technik-${date}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
