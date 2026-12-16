import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Schon besuchte Seiten bleiben 5 Minuten im Browser und öffnen sich sofort.
  // Eigene Änderungen (Server-Aktionen mit revalidatePath) leeren den Speicher sofort.
  experimental: {
    staleTimes: { dynamic: 300, static: 600 },
  },
};

export default nextConfig;
