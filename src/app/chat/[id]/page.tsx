import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ChatRoom } from "@/components/chat/ChatRoom";
import { CallButtons } from "@/components/calls/CallButtons";
import { ActionForm } from "@/components/form/ActionForm";
import { SelectField } from "@/components/form/Field";
import { can, requireUser } from "@/lib/auth";
import { CHAT_KINDS } from "@/lib/chat";
import { requireSupabaseConfig } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { groupMember, loadMessages, setMuted } from "../actions";

export const metadata: Metadata = { title: "Chat" };

export default function ChatRoomPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Room params={params} />
    </Suspense>
  );
}

async function Room({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, "chat.use")) return <NoAccess permission="chat.use" />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createClient();
  const [{ data: list }, { data: members }, initial, { data: zentral }] = await Promise.all([
    supabase.rpc("chat_list"),
    supabase.rpc("chat_members", { p_conv: id }),
    loadMessages(id),
    supabase.from("conversations").select("id").eq("kind", "zentral").maybeSingle(),
  ]);
  const conv = ((list ?? []) as { id: string; kind: string; title: string; muted: boolean }[]).find((c) => c.id === id);
  if (!conv || !initial.ok) notFound();
  const people = (members ?? []) as { id: string; name: string; is_admin: boolean }[];
  const { url, publishableKey } = requireSupabaseConfig();
  const isGroupAdmin = conv.kind === "gruppe" && (people.find((p) => p.id === user.id)?.is_admin || can(user, "messages.manage"));
  const { data: everyone } = conv.kind === "gruppe" && isGroupAdmin && zentral
    ? await supabase.rpc("chat_members", { p_conv: zentral.id })
    : { data: [] };
  const addable = ((everyone ?? []) as { id: string; name: string }[]).filter((p) => !people.some((m) => m.id === p.id));
  const { data: order } = conv.kind === "auftrag" ? await supabase.from("conversations").select("order_id").eq("id", id).maybeSingle() : { data: null };

  const { data: ownerInvisible } = user.isOwner ? await supabase.rpc("owner_invisible") : { data: false };
  return (
    <>
      <header className="page-header chat-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/chat">Chat</Link> / {CHAT_KINDS[conv.kind] ?? conv.kind}</p>
          <h1 className="page-title">{conv.title}</h1>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>{people.length} {people.length === 1 ? "Person" : "Personen"}{conv.muted ? " · stummgeschaltet" : ""}</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {conv.kind !== "zentral" && <CallButtons conversationId={id} />}
          {order?.order_id && <Link className="btn" href={`/auftraege/${order.order_id}`}>Zum Auftrag</Link>}
          <details className="chat-info">
            <summary className="btn">Infos</summary>
            <div className="chat-info__panel card">
              <ActionForm action={setMuted} submitLabel={conv.muted ? "Benachrichtigungen einschalten" : "Stummschalten"} variant="secondary">
                <input type="hidden" name="conversation_id" value={id} />
                <input type="hidden" name="muted" value={conv.muted ? "0" : "1"} />
              </ActionForm>
              <h2 className="card__title" style={{ fontSize: 15 }}>Personen</h2>
              <ul className="list">
                {people.map((p) => (
                  <li key={p.id} className="list__row">
                    <span>{p.name}{p.is_admin && conv.kind === "gruppe" ? " (Admin)" : ""}{p.id === user.id ? " (du)" : ""}</span>
                    {conv.kind === "gruppe" && isGroupAdmin && p.id !== user.id && (
                      <ActionForm action={groupMember} submitLabel="Entfernen" pendingLabel="…" variant="danger" className="form">
                        <input type="hidden" name="conversation_id" value={id} />
                        <input type="hidden" name="user_id" value={p.id} />
                        <input type="hidden" name="remove" value="1" />
                      </ActionForm>
                    )}
                  </li>
                ))}
              </ul>
              {conv.kind === "gruppe" && isGroupAdmin && addable.length > 0 && (
                <ActionForm action={groupMember} submitLabel="Hinzufügen" variant="secondary">
                  <input type="hidden" name="conversation_id" value={id} />
                  <SelectField label="Person hinzufügen" name="user_id" required defaultValue="">
                    <option value="" disabled>– Person wählen –</option>
                    {addable.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </SelectField>
                </ActionForm>
              )}
              {conv.kind === "gruppe" && (
                <ActionForm action={groupMember} submitLabel="Gruppe verlassen" variant="danger">
                  <input type="hidden" name="conversation_id" value={id} />
                  <input type="hidden" name="user_id" value={user.id} />
                  <input type="hidden" name="remove" value="1" />
                  <input type="hidden" name="self" value="1" />
                </ActionForm>
              )}
            </div>
          </details>
        </div>
      </header>
      {user.isOwner && ownerInvisible && conv.kind !== "einzel" && conv.kind !== "gruppe" && (
        <p className="notice notice--info" style={{ margin: 0 }}>
          Unsichtbar-Modus: Deine Nachrichten in diesem Chat sehen nur Administratoren und Personen, die du mit @Vorname Nachname erwähnst.
        </p>
      )}
      <ChatRoom
        conversationId={id}
        userId={user.id}
        members={people.map(({ id: pid, name }) => ({ id: pid, name }))}
        initial={initial.messages}
        canModerate={can(user, "messages.manage")}
        supabaseUrl={url}
        supabaseKey={publishableKey}
      />
    </>
  );
}
