import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/PageSkeleton";
import { requireUser } from "@/lib/auth";
import { PollForm } from "./PollForm";

export const metadata: Metadata = { title: "Neue Umfrage" };

export default function NewPollPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewPoll />
    </Suspense>
  );
}

async function NewPoll() {
  await requireUser();
  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/umfragen">Umfragen</Link></p>
          <h1 className="page-title">Neue Umfrage</h1>
        </div>
      </header>
      <section className="card"><PollForm /></section>
    </>
  );
}
