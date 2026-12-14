import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/AuthCard";
import { PageSkeleton } from "@/components/PageSkeleton";
import { signOut } from "@/app/auth-actions";
import { getCurrentUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Freigabe" };

export default function ApprovalPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Approval />
    </Suspense>
  );
}

const TEXT = {
  pending: ["Warte auf Freigabe", "Dein Konto wurde angelegt. Ein Administrator oder der Owner muss es noch freigeben. Danach kannst du das AK Technik Center nutzen."],
  blocked: ["Konto gesperrt", "Dein Konto wurde gesperrt. Wende dich bitte an den Owner oder einen Administrator."],
  alumni: ["Mitgliedschaft beendet", "Deine Mitgliedschaft im AK Technik ist beendet. Für einen Wiedereintritt wende dich bitte an den Owner oder einen Administrator."],
} as const;

async function Approval() {
  const user = await getCurrentUser();
  if (!user) redirect("/anmelden");
  if (user.isOwner || user.profile.status === "active") redirect("/");
  const [title, body] = TEXT[user.profile.status as keyof typeof TEXT];

  return (
    <AuthCard title={title}>
      <p className="text-soft" style={{ margin: 0, lineHeight: 1.5 }}>
        {body}
      </p>
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>
        Angemeldet als {user.email}
      </p>
      <form action={signOut}>
        <button type="submit" className="btn">
          Abmelden
        </button>
      </form>
    </AuthCard>
  );
}
