import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_COLORS } from "@/lib/badge";

export interface BadgeDesign {
  title: string;
  subtitle: string;
  logoPath: string | null;
  logoUrl: string | null;
  colors: Record<string, string>;
}

/** Ausweis-Design (Titel, Logo, Farben je Rolle) – auch ohne Anmeldung lesbar (Besucher-Link). */
export async function loadBadgeDesign(supabase: SupabaseClient): Promise<BadgeDesign> {
  const { data } = await supabase.from("badge_design").select("title, subtitle, logo_path, colors").maybeSingle();
  const logoPath = (data?.logo_path as string | null) ?? null;
  return {
    title: (data?.title as string) ?? "AK Technik",
    subtitle: (data?.subtitle as string) ?? "",
    logoPath,
    logoUrl: logoPath ? supabase.storage.from("branding").getPublicUrl(logoPath).data.publicUrl : null,
    colors: { ...DEFAULT_COLORS, ...((data?.colors as Record<string, string>) ?? {}) },
  };
}
