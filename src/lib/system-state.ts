import "server-only";
import { cache } from "react";
import { createClient } from "./supabase/server";

export interface SystemState {
  maintenance: boolean;
  maintenance_message: string;
  emergency: boolean;
  emergency_message: string;
  since: string;
  /** Wahr, wenn die aktuelle Person die App gerade nicht nutzen darf (nicht Owner/Admin). */
  blocked: boolean;
  disabled: { key: string; label: string }[];
}

/** Wartungs-/Notfallmodus und abgeschaltete Funktionen – einmal pro Anfrage. Bei Fehlern gilt „normal“. */
export const getSystemState = cache(async (): Promise<SystemState | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("system_state_public");
  if (error || !data) return null;
  return data as SystemState;
});
