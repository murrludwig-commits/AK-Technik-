import type { Metadata, Viewport } from "next";
import { Inter, Space_Grotesk } from "next/font/google";
import { Suspense } from "react";
import { SystemBanner } from "@/components/SystemBanner";
import { AppNav } from "@/components/AppNav";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const spaceGrotesk = Space_Grotesk({ subsets: ["latin"], variable: "--font-space-grotesk", display: "swap" });

export const metadata: Metadata = {
  title: {
    default: "AK Technik Center",
    template: "%s · AK Technik Center",
  },
  description: "Verwaltungs- und Organisationsplattform für den AK Technik",
  applicationName: "AK Technik Center",
  appleWebApp: { capable: true, title: "AK Technik", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#070e22",
  colorScheme: "dark",
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="de" className={`${inter.variable} ${spaceGrotesk.variable}`}>
      <body>
        <a href="#inhalt" className="skip-link">
          Zum Inhalt springen
        </a>
        <div className="app">
          <Suspense fallback={null}>
            <SystemBanner />
          </Suspense>
          <main id="inhalt" className="app__main">
            {children}
          </main>
          <Suspense fallback={null}>
            <AppNav />
          </Suspense>
        </div>
      </body>
    </html>
  );
}
