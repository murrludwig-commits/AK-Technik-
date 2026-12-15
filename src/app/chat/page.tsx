import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { Field, SelectField } from "@/components/form/Field";
import { can, requireUser } from "@/lib/auth";
import { CHAT_KINDS } from "@/lib/chat";
import { createClient } from "@/lib/supabase/server";
import { createGroup, openChatFor, openDirect } from "./actions";

export const metadata: Metadata = { title: "Chat" };

type Search = Promise<{ q?: string }>;
const dayFmt = new Intl.DateTimeFormat("de-DE", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Europe/Berlin" });
const timeFmt = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const shortFmt = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" });
/** Heute: Uhrzeit, sonst Datum. */
function when(iso: string, today: string): string {
  const d = new Date(iso);
  return dayFmt.format(d) === today ? timeFmt.format(d) : shortFmt.format(d);
}
/** Heutiges Datum – als Funktion, damit es beim Abruf bestimmt wird. */
function todayBerlin(): string {
  return dayFmt.format(new Date());
}

export default function ChatPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ChatList searchParams={searchParams} />
    </Suspense>
  );
}

interface Row { id: string; kind: string; title: string; last_message_at: string | null; last_body: string | null; last_sender: string | null; unread: number; muted: boolean }
interface Hit { id: string; conversation_id: string; title: string; body: string; sender: string | null; created_at: string }

async function ChatList({ searchParams }: { searchParams: Search }) {
  const user = await requireUser();
  if (!can(user, "chat.use")) return <NoAccess permission="chat.use" />;
  const { q = "" } = await searchParams;
  const term = q.trim().slice(0, 80);
  const supabase = await createClient();
  const [{ data: rows, error }, { data: people }, { data: hits }] = await Promise.all([
    supabase.rpc("chat_list"),
    supabase.rpc("chat_members", { p_conv: (await supabase.from("conversations").select("id").eq("kind", "zentral").maybeSingle()).data?.id ?? "00000000-0000-0000-0000-000000000000" }),
    term.length >= 2 ? supabase.rpc("chat_search", { p_q: term }) : Promise.resolve({ data: [] as Hit[] }),
  ]);
  const list = (rows ?? []) as Row[];
  const today = todayBerlin();
  const others = ((people ?? []) as { id: string; name: string }[]).filter((p) => p.id !== user.id);
  const hasClass = user.profile.class_level !== null && user.profile.class_level !== undefined;
  const hasClassChat = list.some((r) => r.kind === "klasse");

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>Kommunikation</p>
          <h1 className="page-title">Chat</h1>
        </div>
        <Link className="btn" href="/benachrichtigungen">Benachrichtigungen</Link>
      </header>

      <form className="toolbar" role="search" aria-label="Nachrichten suchen">
        <div className="field" style={{ flex: "1 1 240px" }}>
          <label htmlFor="q">Nachrichten durchsuchen</label>
          <input id="q" name="q" type="search" defaultValue={q} placeholder="mind. 2 Zeichen" />
        </div>
        <button type="submit" className="btn">Suchen</button>
      </form>

      {term.length >= 2 && (
        <section className="card" aria-labelledby="h-hits">
          <h2 id="h-hits" className="card__title">Suchergebnisse für „{term}“</h2>
          {(hits ?? []).length === 0 ? <p className="muted">Nichts gefunden.</p> : (
            <ul className="list">
              {((hits ?? []) as Hit[]).map((h) => (
                <li key={h.id} className="list__row" style={{ display: "block" }}>
                  <Link href={`/chat/${h.conversation_id}`}><strong>{h.title}</strong></Link>
                  <span className="muted" style={{ fontSize: 12 }}> · {h.sender ?? "–"} · {when(h.created_at, today)}</span>
                  <p style={{ margin: "2px 0 0" }}>{h.body}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {error && <p className="notice notice--error">Chats konnten nicht geladen werden: {error.message}</p>}
      <section className="card" aria-labelledby="h-chats">
        <h2 id="h-chats" className="card__title">Meine Chats</h2>
        <ul className="chatlist">
          {list.map((r) => (
            <li key={r.id}>
              <Link href={`/chat/${r.id}`} className={`chatlist__item${r.unread > 0 ? " has-unread" : ""}`}>
                <span className="chatlist__avatar" aria-hidden="true">{r.kind === "zentral" ? "AK" : r.title.slice(0, 2).toUpperCase()}</span>
                <span className="chatlist__text">
                  <span className="chatlist__title">{r.title} <span className="chip chip--neutral">{CHAT_KINDS[r.kind] ?? r.kind}</span>{r.muted && <span className="muted"> · stumm</span>}</span>
                  <span className="chatlist__last">{r.last_body ? `${r.last_sender ? r.last_sender + ": " : ""}${r.last_body}` : "Noch keine Nachrichten"}</span>
                </span>
                <span className="chatlist__side">
                  {r.last_message_at && <span className="muted" style={{ fontSize: 12 }}>{when(r.last_message_at, today)}</span>}
                  {r.unread > 0 && <span className="chatlist__badge" aria-label={`${r.unread} ungelesen`}>{r.unread > 99 ? "99+" : r.unread}</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <div className="grid">
        <section className="card" aria-labelledby="h-direct">
          <h2 id="h-direct" className="card__title">Einzelchat starten</h2>
          {others.length === 0 ? <p className="muted">Noch keine weiteren Mitglieder mit Chat-Zugang.</p> : (
            <ActionForm action={openDirect} submitLabel="Chat öffnen" pendingLabel="Wird geöffnet …">
              <SelectField label="Person" name="user_id" required defaultValue="">
                <option value="" disabled>– Person wählen –</option>
                {others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </SelectField>
            </ActionForm>
          )}
        </section>
        <section className="card" aria-labelledby="h-group">
          <h2 id="h-group" className="card__title">Neue Gruppe</h2>
          <ActionForm action={createGroup} submitLabel="Gruppe anlegen" pendingLabel="Wird angelegt …">
            <Field label="Gruppenname" name="title" required minLength={2} maxLength={80} />
            {others.length > 0 && (
              <fieldset className="fieldset">
                <legend>Mitglieder</legend>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: "0 16px" }}>
                  {others.map((p) => <label key={p.id} className="check"><input type="checkbox" name="members" value={p.id} /> {p.name}</label>)}
                </div>
              </fieldset>
            )}
          </ActionForm>
        </section>
        {hasClass && !hasClassChat && (
          <section className="card" aria-labelledby="h-class">
            <h2 id="h-class" className="card__title">Klassenchat</h2>
            <p className="muted">Chat für alle AK-Mitglieder deiner Klasse ({user.profile.class_level}{user.profile.class_label ?? ""}).</p>
            <ActionForm action={openChatFor} submitLabel="Klassenchat öffnen" variant="secondary">
              <input type="hidden" name="kind" value="klasse" />
            </ActionForm>
          </section>
        )}
      </div>
    </>
  );
}
