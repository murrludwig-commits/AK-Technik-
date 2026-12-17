import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { can, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { revokeCalendarFeed } from "../actions";
import { FeedLink } from "./FeedLink";

export const metadata: Metadata = { title: "Kalender-Abo" };
const dtFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" });

export default function FeedPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Feed />
    </Suspense>
  );
}

async function Feed() {
  const user = await requireUser();
  if (!can(user, "calendar.view")) return <NoAccess permission="calendar.view" />;
  const supabase = await createClient();
  const { data: feed } = await supabase.from("calendar_feeds").select("created_at, last_used").eq("user_id", user.id).maybeSingle();

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/kalender">Kalender</Link></p>
          <h1 className="page-title">Kalender-Abo fürs Handy</h1>
        </div>
      </header>

      <section className="card" aria-labelledby="h-abo">
        <h2 id="h-abo" className="card__title">Dein persönlicher Abo-Link</h2>
        <p className="muted" style={{ marginTop: 0, fontSize: 14, lineHeight: 1.5 }}>
          Mit dem Abo-Link erscheinen alle AK-Termine, die du sehen darfst, automatisch in deinem Handy-Kalender (iPhone, Android, Outlook) und werden etwa stündlich aktualisiert.
          Der Link ist geheim wie ein Passwort: Wer ihn kennt, sieht deine Termine. Gib ihn nicht weiter.
        </p>
        {feed ? (
          <p style={{ fontSize: 14 }}>
            Aktiver Link seit {dtFmt.format(new Date(feed.created_at))}
            {feed.last_used ? ` · zuletzt abgerufen ${dtFmt.format(new Date(feed.last_used))}` : " · noch nicht abgerufen"}
          </p>
        ) : (
          <p style={{ fontSize: 14 }}>Du hast noch keinen Abo-Link.</p>
        )}
        <FeedLink hasFeed={!!feed} />
        {feed && (
          <ActionForm action={revokeCalendarFeed} submitLabel="Abo-Link löschen" variant="danger" className="form" >
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>Zum Beispiel, wenn du dein Handy verloren hast.</p>
          </ActionForm>
        )}
      </section>

      <section className="card" aria-labelledby="h-anleitung">
        <h2 id="h-anleitung" className="card__title">So trägst du ihn ein</h2>
        <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6, fontSize: 14 }}>
          <li><strong>iPhone/iPad:</strong> „Im Kalender abonnieren“ antippen und bestätigen. Oder: Einstellungen → Kalender → Accounts → Account hinzufügen → Andere → Kalenderabo hinzufügen → Link einfügen.</li>
          <li><strong>Android (Google Kalender):</strong> Am PC auf „Google Kalender“ klicken oder in calendar.google.com „Weitere Kalender +“ → „Per URL“ → Link einfügen. Das Handy übernimmt ihn automatisch.</li>
          <li><strong>Outlook:</strong> Kalender → Kalender hinzufügen → Aus dem Internet abonnieren → Link einfügen.</li>
        </ul>
      </section>
    </>
  );
}
