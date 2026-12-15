import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/PageSkeleton";
import { NotificationLink } from "@/components/chat/NotificationLink";
import { PushToggle } from "@/components/chat/PushToggle";
import { ActionForm } from "@/components/form/ActionForm";
import { Field } from "@/components/form/Field";
import { can, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { markAllRead, saveSettings, sendSystemMessage } from "./actions";

export const metadata: Metadata = { title: "Benachrichtigungen" };

const dt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" });

export default function NotificationsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Notifications />
    </Suspense>
  );
}

async function Notifications() {
  const user = await requireUser();
  const supabase = await createClient();
  const [{ data: items }, { data: kinds }, { data: settings }] = await Promise.all([
    supabase.from("notifications").select("id, kind, title, body, link, created_at, read_at").order("created_at", { ascending: false }).limit(100),
    supabase.from("notification_kinds").select("key, label").order("sort"),
    supabase.from("notification_settings").select("kind, enabled"),
  ]);
  const off = new Set((settings ?? []).filter((s) => !s.enabled).map((s) => s.kind));
  const unread = (items ?? []).filter((n) => !n.read_at).length;
  const canBroadcast = user.isOwner || can(user, "messages.manage");

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>Kommunikation</p>
          <h1 className="page-title">Benachrichtigungen</h1>
          <p className="muted" style={{ margin: 0 }}>{unread ? `${unread} ungelesen` : "Alles gelesen"}</p>
        </div>
        {unread > 0 && <ActionForm action={markAllRead} submitLabel="Alle als gelesen markieren" variant="secondary" pendingLabel="…" />}
      </header>

      <section className="card" aria-labelledby="h-list">
        <h2 id="h-list" className="card__title">Neueste</h2>
        {(items ?? []).length === 0 && <p className="muted">Noch keine Benachrichtigungen.</p>}
        <ul className="notif-list">
          {(items ?? []).map((n) => (
            <li key={n.id}>
              <NotificationLink id={n.id} href={n.link ?? "/benachrichtigungen"} unread={!n.read_at}>
                <span className="notif__title">{n.title}</span>
                {n.body && <span className="notif__body">{n.body}</span>}
                <span className="notif__time">{dt.format(new Date(n.created_at))}</span>
              </NotificationLink>
            </li>
          ))}
        </ul>
      </section>

      <div className="grid">
        <section className="card" aria-labelledby="h-push">
          <h2 id="h-push" className="card__title">Push-Meldungen aufs Handy</h2>
          <PushToggle />
        </section>
        <section className="card" aria-labelledby="h-settings">
          <h2 id="h-settings" className="card__title">Was möchtest du gemeldet bekommen?</h2>
          <ActionForm action={saveSettings} submitLabel="Einstellungen speichern">
            {(kinds ?? []).map((k) => (
              <label key={k.key} className="check"><input type="checkbox" name={`kind_${k.key}`} defaultChecked={!off.has(k.key)} /> {k.label}</label>
            ))}
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>Einzelne Chats kannst du im Chat unter „Infos“ stummschalten. Im zentralen AK-Technik-Chat wirst du nur bei Erwähnungen benachrichtigt.</p>
          </ActionForm>
        </section>

        {canBroadcast && (
          <section className="card" aria-labelledby="h-system">
            <h2 id="h-system" className="card__title">{user.isOwner ? "Owner-Mitteilung" : "Systemmitteilung"} an alle</h2>
            <ActionForm action={sendSystemMessage} submitLabel="An alle senden" pendingLabel="Wird gesendet …">
              <Field label="Titel" name="title" required minLength={2} maxLength={120} />
              <div className="field">
                <label htmlFor="body">Text (optional)</label>
                <textarea id="body" name="body" rows={3} maxLength={500} />
              </div>
            </ActionForm>
          </section>
        )}
      </div>
    </>
  );
}
