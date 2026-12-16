import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Profile, Role } from "@/lib/types";
import { getSystemState } from "@/lib/system-state";
import { needsClass } from "@/lib/class-check";

export interface CurrentUser {
  id: string;
  email: string | null;
  profile: Profile;
  role: Role | null;
  permissions: Set<string>;
  isOwner: boolean;
}

/** Angemeldeter Benutzer inkl. Profil und wirksamer Rechte – einmal pro Anfrage. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims?.sub;
  if (!userId) return null;

  const [{ data: profile }, { data: perms }] = await Promise.all([
    supabase.from("profiles").select("*, role:roles(*)").eq("id", userId).maybeSingle(),
    supabase.rpc("my_permissions"),
  ]);
  if (!profile) return null;

  const { role, ...rest } = profile as Profile & { role: Role | null };
  return {
    id: userId,
    email: rest.email,
    profile: rest,
    role,
    permissions: new Set((perms as string[] | null) ?? []),
    isOwner: rest.is_owner,
  };
});

/**
 * Seite nur für angemeldete, aktive Benutzer.
 * Nicht freigegebene, gesperrte oder ehemalige Konten landen auf /freigabe.
 */
export async function requireUser(opts: { allowMissingClass?: boolean } = {}): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/anmelden");
  // Zwei-Faktor-Anmeldung eingerichtet, aber in dieser Sitzung noch kein Code eingegeben
  if (await needsSecondFactor()) redirect("/anmelden/code");
  if (!user.isOwner && user.profile.status !== "active") redirect("/freigabe");
  // Wartungs- und Notfallmodus: nur Owner und Admins (die Datenbank sperrt die Rechte zusätzlich selbst)
  const state = await getSystemState();
  if (state?.blocked) redirect("/wartung");
  // Ohne Klasse (und nicht Lehrer/in) geht nichts – sonst klappt der automatische Austritt nicht.
  if (!opts.allowMissingClass && needsClass(user.profile)) redirect("/profil/klasse");
  return user;
}

export function can(user: CurrentUser, permission: string): boolean {
  return user.isOwner || user.permissions.has(permission);
}

/** Wahr, wenn ein zweiter Faktor eingerichtet ist, die Sitzung ihn aber noch nicht bestätigt hat (aal1 → aal2). */
export async function needsSecondFactor(): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  return Boolean(data && data.nextLevel === "aal2" && data.currentLevel !== "aal2");
}
