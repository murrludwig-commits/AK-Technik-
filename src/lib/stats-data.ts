import "server-only";
import { resolvePeriod, type StatsOverview } from "./stats";
import { createClient } from "./supabase/server";
import { berlinDay } from "./time";

function today(): string {
  return berlinDay(new Date());
}

/** Lädt die Statistik für den gewählten Zeitraum (gemeinsam für Seite, Bericht und Export). Rechte prüft die Datenbank. */
export async function loadStats(zeitraum?: string, von?: string, bis?: string) {
  const period = resolvePeriod(zeitraum, today(), von, bis);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("stats_overview", { p_from: period.von, p_to: period.bis });
  return { period, stats: (data ?? null) as StatsOverview | null, error: error?.message ?? null };
}
