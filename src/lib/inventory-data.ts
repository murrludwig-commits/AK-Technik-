import "server-only";
import { createClient } from "@/lib/supabase/server";

export interface Category {
  id: string;
  name: string;
  description: string;
  sort: number;
}

export interface LocationRow {
  id: string;
  parent_id: string | null;
  name: string;
  kind: string;
  /** Vollständiger Pfad, z. B. „Technikraum › Regal A › Fach 2“ */
  path: string;
  depth: number;
}

/** Baut Pfade aus der flachen Liste (Schutz gegen Zyklen: max. 10 Ebenen). */
export function withPaths(rows: Omit<LocationRow, "path" | "depth">[]): LocationRow[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const result = rows.map((r) => {
    const names: string[] = [];
    let cur: typeof r | undefined = r;
    for (let i = 0; cur && i < 10; i++) {
      names.unshift(cur.name);
      cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
    }
    return { ...r, path: names.join(" › "), depth: names.length - 1 };
  });
  return result.sort((a, b) => a.path.localeCompare(b.path, "de"));
}

export async function loadMasterData(): Promise<{ categories: Category[]; locations: LocationRow[] }> {
  const supabase = await createClient();
  const [{ data: categories }, { data: locations }] = await Promise.all([
    supabase.from("item_categories").select("id, name, description, sort").order("sort").order("name"),
    supabase.from("locations").select("id, parent_id, name, kind"),
  ]);
  return { categories: (categories ?? []) as Category[], locations: withPaths((locations ?? []) as Omit<LocationRow, "path" | "depth">[]) };
}
