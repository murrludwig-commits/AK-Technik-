import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/PageSkeleton";
import { getSystemState } from "@/lib/system-state";

export const metadata: Metadata = { title: "Wartung" };

export default function MaintenancePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Maintenance />
    </Suspense>
  );
}

async function Maintenance() {
  const s = await getSystemState();
  const active = s && (s.maintenance || s.emergency);
  if (!active) {
    return (
      <section className="card" style={{ maxWidth: 560, margin: "40px auto" }}>
        <h1 className="page-title">Alles wieder in Betrieb</h1>
        <p className="muted" style={{ margin: 0 }}>Das AK Technik Center ist wieder für alle erreichbar.</p>
        <Link href="/" className="btn btn--primary" style={{ alignSelf: "flex-start" }}>Zur Startseite</Link>
      </section>
    );
  }
  const emergency = s.emergency;
  const message = emergency ? s.emergency_message : s.maintenance_message;
  return (
    <section className="card" style={{ maxWidth: 560, margin: "40px auto" }} aria-labelledby="h-wartung">
      <p className="eyebrow" style={{ margin: 0 }}>AK Technik Center</p>
      <h1 id="h-wartung" className="page-title">{emergency ? "Vorübergehend gesperrt" : "Wartungsarbeiten"}</h1>
      <p style={{ margin: 0, lineHeight: 1.5 }}>
        {message || (emergency
          ? "Aus Sicherheitsgründen ist die App gerade nur für Owner und Admins zugänglich."
          : "Die App wird gerade gewartet und ist bald wieder für alle verfügbar.")}
      </p>
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>Seit {new Date(s.since).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "medium", timeStyle: "short" })} · Bitte später neu laden.</p>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <Link href="/wartung" className="btn">Neu prüfen</Link>
        <Link href="/anmelden" className="btn">Als Owner/Admin anmelden</Link>
      </div>
    </section>
  );
}
