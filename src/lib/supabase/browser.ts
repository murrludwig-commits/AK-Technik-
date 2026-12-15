"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null = null;

/**
 * Supabase im Browser – nur für Live-Aktualisierung und direktes Hochladen von Dateien.
 * Alle Rechte prüft die Datenbank (RLS); Schreiben läuft weiter über Server Actions.
 */
export function browserClient(url: string, publishableKey: string): SupabaseClient {
  client ??= createBrowserClient(url, publishableKey);
  return client;
}
