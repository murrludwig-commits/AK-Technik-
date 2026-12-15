import { NextResponse, type NextRequest } from "next/server";
import { can, getCurrentUser } from "@/lib/auth";
import { SCAN_METHOD } from "@/lib/badge";
import { csvRow } from "@/lib/inventory";
import { createClient } from "@/lib/supabase/server";

const dt = new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "medium", timeZone: "Europe/Berlin" });

/** Scanprotokoll als CSV (Semikolon, UTF-8 mit BOM → öffnet direkt in Excel). Nur für Ausweis-Verwalter. */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user || (!user.isOwner && user.profile.status !== "active") || !can(user, "badges.manage")) {
    return new NextResponse("Keine Berechtigung", { status: 403 });
  }
  const sp = request.nextUrl.searchParams;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("badge_scan_log", {
    p_only_invalid: sp.get("nur") === "ungueltig", p_card: (sp.get("karte") ?? "").slice(0, 12), p_limit: 2000,
  });
  if (error) return new NextResponse("Export fehlgeschlagen", { status: 500 });
  const lines = [csvRow(["Zeit", "Ergebnis", "Grund", "Art", "Karte", "Name", "Geprüft von"])];
  for (const r of (data ?? []) as { scanned_at: string; valid: boolean; reason: string; method: string; card_number: string | null; name: string; scanned_by_name: string }[]) {
    lines.push(csvRow([dt.format(new Date(r.scanned_at)), r.valid ? "gültig" : "ungültig", r.reason, SCAN_METHOD[r.method] ?? r.method, r.card_number ?? "", r.name, r.scanned_by_name]));
  }
  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse("﻿" + lines.join("\r\n"), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="ausweis-scans-${date}.csv"`, "cache-control": "no-store" },
  });
}
