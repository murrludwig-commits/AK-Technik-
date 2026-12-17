import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/PageSkeleton";
import { requireUser } from "@/lib/auth";
import { changeMyClass } from "../actions";
import { ClassForm } from "../ClassForm";

export const metadata: Metadata = { title: "Klasse ändern" };

export default function ChangeClassPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ChangeClass />
    </Suspense>
  );
}

async function ChangeClass() {
  const user = await requireUser({ allowMissingClass: true });
  const p = user.profile;
  const isStudent = p.person_type === "schueler";
  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/profil">Profil</Link></p>
          <h1 className="page-title">Klasse ändern</h1>
        </div>
      </header>
      <section className="card">
        <p className="muted" style={{ marginTop: 0, fontSize: 14, lineHeight: 1.5 }}>
          Bisher: <strong>{p.person_type === "lehrer" ? "Lehrer/in" : p.class_label ?? (p.class_level ? `Klasse ${p.class_level}` : "–")}</strong>.
          {isStudent && !user.isOwner && " Die Klassenstufe kann nur gleich bleiben oder steigen. Zum Wechsel zu Lehrer/in oder bei einem Fehler hilft die AK-Leitung."}
          {" "}Zum 1. August steigt die Klasse automatisch um eins (höchstens bis Klasse 9). Aus deiner Klasse wird berechnet, wann deine Mitgliedschaft endet (31. Juli nach Klasse 9).
        </p>
        <ClassForm
          action={changeMyClass}
          submitLabel="Klasse speichern"
          allowTeacher={!isStudent || user.isOwner}
          initial={{ type: p.person_type ?? "schueler", level: p.class_level, label: p.class_label }}
        />
      </section>
    </>
  );
}
