import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/** Sicherung herunterladen (nur Owner): kurzlebiger, signierter Link auf die Datei im privaten Speicher. */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user?.isOwner) return new NextResponse("Nur der Owner kann Sicherungen herunterladen", { status: 403 });
  const path = request.nextUrl.searchParams.get("pfad") ?? "";
  if (!/^\d{4}-\d{2}\/ak-technik-[\w-]+\.json\.gz$/.test(path)) return new NextResponse("Ungültige Sicherung", { status: 400 });
  const supabase = await createClient();
  const { data, error } = await supabase.storage.from("backups").createSignedUrl(path, 60, { download: path.split("/").pop() });
  if (error || !data) return new NextResponse("Sicherung nicht gefunden", { status: 404 });
  return NextResponse.redirect(data.signedUrl);
}
