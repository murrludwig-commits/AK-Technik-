import "server-only";

export interface AuthSettings {
  google: boolean;
  apple: boolean;
  passkeys: boolean;
}

/** Welche Anmeldewege im Supabase-Projekt eingeschaltet sind (öffentliche Einstellung, 5 Minuten zwischengespeichert). */
export async function getAuthSettings(): Promise<AuthSettings> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return { google: false, apple: false, passkeys: false };
  try {
    const res = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key }, next: { revalidate: 300 } });
    if (!res.ok) return { google: false, apple: false, passkeys: false };
    const s = (await res.json()) as { external?: Record<string, boolean>; passkeys_enabled?: boolean };
    return { google: Boolean(s.external?.google), apple: Boolean(s.external?.apple), passkeys: Boolean(s.passkeys_enabled) };
  } catch {
    return { google: false, apple: false, passkeys: false };
  }
}
