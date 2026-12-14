import { describe, expect, it } from "vitest";
import { checkDatabase, type HealthRpc } from "@/lib/health";
import { readSupabaseConfig } from "@/lib/env";

const clock = () => {
  let t = 0;
  return () => (t += 25);
};

const rpc = (result: { data: unknown; error: { message: string } | null } | Error): HealthRpc => ({
  rpc: () => (result instanceof Error ? Promise.reject(result) : Promise.resolve(result)),
});

describe("checkDatabase", () => {
  it("meldet 'nicht eingerichtet' ohne Konfiguration", async () => {
    const r = await checkDatabase(null);
    expect(r.status).toBe("unconfigured");
  });

  it("meldet 'ok' mit Zeit und Schema bei gültiger Antwort", async () => {
    const r = await checkDatabase(
      rpc({ data: { ok: true, db_time: "2026-12-14T15:00:00Z", schema_version: "20261214000001" }, error: null }),
      clock(),
    );
    expect(r).toMatchObject({ status: "ok", latencyMs: 25, schemaVersion: "20261214000001" });
  });

  it("meldet einen Fehler der Datenbank", async () => {
    const r = await checkDatabase(rpc({ data: null, error: { message: "permission denied" } }), clock());
    expect(r.status).toBe("error");
    expect(r.message).toContain("permission denied");
  });

  it("meldet unerwartete Antworten als Fehler", async () => {
    const r = await checkDatabase(rpc({ data: { ok: false }, error: null }), clock());
    expect(r.status).toBe("error");
  });

  it("fängt Netzwerkfehler ab", async () => {
    const r = await checkDatabase(rpc(new Error("fetch failed")));
    expect(r.status).toBe("error");
    expect(r.message).toContain("fetch failed");
  });
});

describe("readSupabaseConfig", () => {
  it("liefert null, wenn ein Wert fehlt oder leer ist", () => {
    expect(readSupabaseConfig({})).toBeNull();
    expect(readSupabaseConfig({ NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: " " })).toBeNull();
  });
  it("liest beide Werte", () => {
    expect(
      readSupabaseConfig({ NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x" }),
    ).toEqual({ url: "https://x.supabase.co", publishableKey: "sb_publishable_x" });
  });
});
