import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** Auflegen beim Schließen der Seite (fetch mit keepalive). */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return NextResponse.json({ ok: false }, { status: 400 });
  const supabase = await createClient();
  const { error } = await supabase.rpc("call_leave", { p_call: id });
  return NextResponse.json({ ok: !error }, { status: error ? 400 : 200 });
}
