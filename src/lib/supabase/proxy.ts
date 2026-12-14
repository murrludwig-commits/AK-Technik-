import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { readSupabaseConfig } from "@/lib/env";
import { isPublicPath } from "@/lib/routes";

/**
 * Erneuert die Supabase-Sitzung bei jeder Anfrage und leitet nicht angemeldete
 * Besucher zur Anmeldung. Die eigentliche Rechteprüfung passiert auf den Seiten
 * und in der Datenbank (RLS) – dies ist nur die schnelle Vorprüfung.
 */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  const config = readSupabaseConfig();
  if (!config) return response;

  const supabase = createServerClient(config.url, config.publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers ?? {}).forEach(([key, value]) => response.headers.set(key, value));
      },
    },
  });

  // Nichts zwischen createServerClient und getClaims ausführen (Supabase-Vorgabe).
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims);

  if (!signedIn && !isPublicPath(request.nextUrl.pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/anmelden";
    url.search = "";
    const redirect = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }
  return response;
}
