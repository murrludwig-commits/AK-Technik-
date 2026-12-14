import "server-only";
import { createClient } from "@supabase/supabase-js";
import { readSupabaseConfig } from "./env";

export type HealthStatus = "ok" | "error" | "unconfigured";

export interface HealthResult {
  status: HealthStatus;
  /** Antwortzeit der Datenbank in Millisekunden */
  latencyMs: number | null;
  /** Uhrzeit laut Datenbank (ISO) */
  dbTime: string | null;
  /** Stand des Datenbankschemas (Name der letzten Migration) */
  schemaVersion: string | null;
  /** Verständliche Meldung für die Statusseite */
  message: string;
}

/** Minimale Schnittstelle, damit die Prüfung ohne echte Datenbank testbar ist. */
export interface HealthRpc {
  rpc(fn: "health_check"): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

export async function checkDatabase(
  client: HealthRpc | null,
  now: () => number = () => performance.now(),
): Promise<HealthResult> {
  if (!client) {
    return {
      status: "unconfigured",
      latencyMs: null,
      dbTime: null,
      schemaVersion: null,
      message: "Supabase ist nicht konfiguriert (Umgebungsvariablen fehlen).",
    };
  }

  const start = now();
  try {
    const { data, error } = await client.rpc("health_check");
    const latencyMs = Math.round(now() - start);
    if (error) {
      return { status: "error", latencyMs, dbTime: null, schemaVersion: null, message: `Datenbankfehler: ${error.message}` };
    }
    const d = (data ?? {}) as { ok?: boolean; db_time?: string; schema_version?: string };
    if (d.ok !== true) {
      return { status: "error", latencyMs, dbTime: null, schemaVersion: null, message: "Unerwartete Antwort der Datenbank." };
    }
    return {
      status: "ok",
      latencyMs,
      dbTime: d.db_time ?? null,
      schemaVersion: d.schema_version ?? null,
      message: "Datenbank erreichbar.",
    };
  } catch (e) {
    return {
      status: "error",
      latencyMs: null,
      dbTime: null,
      schemaVersion: null,
      message: `Datenbank nicht erreichbar: ${e instanceof Error ? e.message : String(e)}`,
    };
  }
}

/** Prüft die echte Supabase-Datenbank des Projekts. */
export async function checkSupabase(): Promise<HealthResult> {
  const config = readSupabaseConfig();
  const client = config
    ? createClient(config.url, config.publishableKey, { auth: { persistSession: false, autoRefreshToken: false } })
    : null;
  return checkDatabase(client as HealthRpc | null);
}
