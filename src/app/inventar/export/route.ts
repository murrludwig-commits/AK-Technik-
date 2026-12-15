import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser, can } from "@/lib/auth";
import { conditionLabel, csvRow, isCondition } from "@/lib/inventory";
import { loadMasterData } from "@/lib/inventory-data";
import { createClient } from "@/lib/supabase/server";

/** Inventar-Export als CSV (Semikolon, UTF-8 mit BOM → öffnet direkt in Excel). */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user || (!user.isOwner && user.profile.status !== "active") || !can(user, "inventory.view")) {
    return new NextResponse("Keine Berechtigung", { status: 403 });
  }
  const sp = request.nextUrl.searchParams;
  const supabase = await createClient();
  const { categories, locations } = await loadMasterData();
  const cat = new Map(categories.map((c) => [c.id, c.name]));
  const loc = new Map(locations.map((l) => [l.id, l.path]));

  let query = supabase.from("items").select("*").order("inventory_number").limit(5000);
  query = sp.get("ansicht") === "archiv" ? query.not("archived_at", "is", null) : query.is("archived_at", null);
  const kategorie = sp.get("kategorie") ?? "";
  if (/^[0-9a-f-]{36}$/.test(kategorie)) query = query.eq("category_id", kategorie);
  const zustand = sp.get("zustand") ?? "";
  if (isCondition(zustand)) query = query.eq("condition", zustand);
  const term = (sp.get("q") ?? "").replace(/[,()*%\\]/g, " ").trim().slice(0, 60);
  if (term) query = query.or(`name.ilike.*${term}*,inventory_number.ilike.*${term}*,manufacturer.ilike.*${term}*,model.ilike.*${term}*,serial_number.ilike.*${term}*`);
  const { data: items, error } = await query;
  if (error) return new NextResponse("Export fehlgeschlagen", { status: 500 });

  const header = ["Inventar-Nr.", "Name", "Kategorie", "Lagerort", "Hersteller", "Modell", "Seriennummer", "Zustand", "Stückzahl", "Mindestbestand", "Kaufdatum", "Kaufpreis (€)", "Aktueller Wert (€)", "Garantie bis", "Beschreibung"];
  const lines = [csvRow(header)];
  for (const i of items ?? []) {
    lines.push(
      csvRow([
        i.inventory_number, i.name, i.category_id ? cat.get(i.category_id) : "", i.location_id ? loc.get(i.location_id) : "",
        i.manufacturer, i.model, i.serial_number, conditionLabel(i.condition), i.quantity, i.min_stock, i.purchase_date,
        i.purchase_price === null ? "" : String(i.purchase_price).replace(".", ","),
        i.current_value === null ? "" : String(i.current_value).replace(".", ","),
        i.warranty_until, i.description,
      ]),
    );
  }
  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse("﻿" + lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="inventar-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
