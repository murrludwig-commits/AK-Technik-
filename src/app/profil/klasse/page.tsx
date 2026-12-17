import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/AuthCard";
import { PageSkeleton } from "@/components/PageSkeleton";
import { requireUser } from "@/lib/auth";
import { needsClass } from "@/lib/class-check";
import { saveMyClass } from "./actions";
import { ClassForm } from "./ClassForm";

export const metadata: Metadata = { title: "Klasse angeben" };

export default function ClassPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ClassPrompt />
    </Suspense>
  );
}

async function ClassPrompt() {
  const user = await requireUser({ allowMissingClass: true });
  if (!needsClass(user.profile)) redirect("/");
  return (
    <AuthCard title="Noch eine Angabe" subtitle={`Hallo ${user.profile.first_name || "du"}!`}>
      <p className="text-soft" style={{ margin: 0, lineHeight: 1.5 }}>
        Bevor es losgeht, trag bitte deine Klasse ein. Daraus berechnet das AK Technik Center, wann deine
        Mitgliedschaft endet (31. Juli nach Klasse 9). Später kannst du sie im Profil ändern – aber nicht niedriger setzen.
        {user.isOwner && " Als Owner wirst du nie automatisch entfernt – die Klasse ist bei dir nur eine Info."}
      </p>
      {!user.isOwner && (
        <p className="notice notice--info" style={{ margin: 0 }}>
          Du bist Lehrer/in? Dann schaltet dich die AK-Leitung frei – melde dich bitte bei ihr.
        </p>
      )}
      <ClassForm action={saveMyClass} allowTeacher={user.isOwner} />
    </AuthCard>
  );
}
