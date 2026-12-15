import "server-only";
import { createClient } from "@/lib/supabase/server";

/** Kurzlebiger Link zu einem Profilfoto (nur für Berechtigte, siehe Storage-Regeln). */
export async function avatarUrl(path: string | null | undefined): Promise<string | null> {
  if (!path) return null;
  const supabase = await createClient();
  const { data } = await supabase.storage.from("avatars").createSignedUrl(path, 600);
  return data?.signedUrl ?? null;
}
