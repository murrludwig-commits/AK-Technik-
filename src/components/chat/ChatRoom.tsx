"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { attachmentKind, formatSize, isAllowedMime, MAX_CHAT_FILE, mentionQuery, safeFileName, type ChatMessage } from "@/lib/chat";
import { browserClient } from "@/lib/supabase/browser";
import { deleteMessage, editMessage, loadMessage, loadMessages, markRead, sendMessage } from "@/app/chat/actions";

interface Member { id: string; name: string }

const timeFmt = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const dayFmt = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Berlin" });
const dayKey = (iso: string) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date(iso));

export function ChatRoom({
  conversationId, userId, members, initial, canModerate, supabaseUrl, supabaseKey,
}: {
  conversationId: string; userId: string; members: Member[]; initial: ChatMessage[];
  canModerate: boolean; supabaseUrl: string; supabaseKey: string;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>(initial);
  const [hasOlder, setHasOlder] = useState(initial.length >= 60);
  const [body, setBody] = useState("");
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [caret, setCaret] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stickToBottom = useRef(true);

  const names = useMemo(() => new Map(members.map((m) => [m.id, m.name])), [members]);
  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);
  const nameOf = (id: string | null) => (id ? names.get(id) ?? "Ehemaliges Mitglied" : "System");

  const upsert = useCallback((m: ChatMessage) => {
    setMessages((list) => {
      const i = list.findIndex((x) => x.id === m.id);
      if (i >= 0) { const copy = [...list]; copy[i] = m; return copy; }
      return [...list, m].sort((a, b) => a.created_at.localeCompare(b.created_at));
    });
  }, []);

  // Automatisch nach unten scrollen, wenn man unten war.
  useEffect(() => {
    const el = listRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  // Gelesen markieren (beim Öffnen und bei neuen Nachrichten, solange die Seite sichtbar ist).
  const lastId = messages.at(-1)?.id;
  useEffect(() => {
    if (document.visibilityState === "visible") void markRead(conversationId);
  }, [conversationId, lastId]);

  // Live-Aktualisierung über Supabase Realtime; zusätzlich alle 20 s Abgleich als Rückfallebene.
  useEffect(() => {
    const supabase = browserClient(supabaseUrl, supabaseKey);
    const channel = supabase
      .channel(`chat-${conversationId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "messages", filter: `conversation_id=eq.${conversationId}` }, async (payload) => {
        const id = (payload.new as { id?: string })?.id;
        if (!id) return;
        const m = await loadMessage(id);
        if (m) upsert(m);
      })
      .subscribe((status) => setLive(status === "SUBSCRIBED"));
    const poll = setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      const r = await loadMessages(conversationId);
      if (r.ok) r.messages.forEach(upsert);
    }, 20000);
    return () => { clearInterval(poll); void supabase.removeChannel(channel); };
  }, [conversationId, supabaseUrl, supabaseKey, upsert]);

  async function older() {
    const first = messages[0];
    if (!first) return;
    const r = await loadMessages(conversationId, first.created_at);
    if (!r.ok) { setError(r.error); return; }
    stickToBottom.current = false;
    setHasOlder(r.messages.length >= 60);
    setMessages((list) => [...r.messages, ...list]);
  }

  async function upload(f: File): Promise<{ path: string; name: string; mime: string; size: number } | string> {
    if (!isAllowedMime(f.type)) return "Diese Dateiart ist nicht erlaubt (Bilder, PDF, Office, Audio, Video, ZIP, Text).";
    if (f.size > MAX_CHAT_FILE) return "Die Datei ist größer als 25 MB.";
    const supabase = browserClient(supabaseUrl, supabaseKey);
    const path = `${conversationId}/${userId}/${crypto.randomUUID().slice(0, 8)}-${safeFileName(f.name)}`;
    const { error: e } = await supabase.storage.from("chat-files").upload(path, f, { contentType: f.type.split(";")[0] });
    if (e) return `Hochladen fehlgeschlagen: ${e.message}`;
    return { path, name: f.name, mime: f.type, size: f.size };
  }

  async function submit(extraFile?: File) {
    if (busy) return;
    setError(null);
    const text = body.trim();
    if (editing) {
      setBusy(true);
      const r = await editMessage(editing.id, text);
      setBusy(false);
      if (!r.ok) { setError(r.error ?? "Fehler"); return; }
      const m = await loadMessage(editing.id);
      if (m) upsert(m);
      setEditing(null); setBody("");
      return;
    }
    const f = extraFile ?? file;
    if (!text && !f) return;
    setBusy(true);
    let attachment = null;
    if (f) {
      const u = await upload(f);
      if (typeof u === "string") { setBusy(false); setError(u); return; }
      attachment = u;
    }
    const r = await sendMessage({ conversationId, body: text, replyTo: replyTo?.id ?? null, attachment });
    setBusy(false);
    if (!r.ok) {
      if (attachment) await browserClient(supabaseUrl, supabaseKey).storage.from("chat-files").remove([attachment.path]);
      setError(r.error);
      return;
    }
    stickToBottom.current = true;
    setBody(""); setReplyTo(null); setFile(null);
    if (fileRef.current) fileRef.current.value = "";
    const m = await loadMessage(r.id);
    if (m) upsert(m);
    inputRef.current?.focus();
  }

  async function remove(m: ChatMessage) {
    if (!window.confirm("Nachricht wirklich löschen?")) return;
    const r = await deleteMessage(m.id);
    if (!r.ok) { setError(r.error ?? "Fehler"); return; }
    const fresh = await loadMessage(m.id);
    if (fresh) upsert(fresh);
  }

  // Sprachnachricht (Browser-Aufnahme, wird als Audiodatei gesendet).
  async function toggleRecording() {
    if (recording) { recorder.current?.stop(); return; }
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Dieses Gerät oder dieser Browser unterstützt keine Sprachaufnahme."); return;
    }
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch { setError("Kein Zugriff auf das Mikrofon. Bitte im Browser erlauben."); return; }
    const type = ["audio/webm", "audio/mp4", "audio/ogg"].find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
    const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    const chunks: Blob[] = [];
    const started = Date.now();
    const tick = setInterval(() => setRecSeconds(Math.round((Date.now() - started) / 1000)), 500);
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      clearInterval(tick);
      stream.getTracks().forEach((t) => t.stop());
      setRecording(false); setRecSeconds(0);
      const mime = (rec.mimeType || type || "audio/webm").split(";")[0];
      const blob = new Blob(chunks, { type: mime });
      if (blob.size < 500) { setError("Die Aufnahme war zu kurz."); return; }
      const ext = mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm";
      void submit(new File([blob], `Sprachnachricht.${ext}`, { type: mime }));
    };
    recorder.current = rec;
    rec.start();
    setRecording(true);
    if (Date.now() - started > 300000) rec.stop();
  }

  const q = mentionQuery(body, caret);
  const suggestions = q === null ? [] : members.filter((m) => m.id !== userId && m.name.toLowerCase().startsWith(q.toLowerCase())).slice(0, 5);
  function pickMention(name: string) {
    const before = body.slice(0, caret).replace(/@([\p{L}\- ]{0,30})$/u, `@${name} `);
    const next = before + body.slice(caret);
    setBody(next);
    setCaret(before.length);
    requestAnimationFrame(() => { inputRef.current?.focus(); inputRef.current?.setSelectionRange(before.length, before.length); });
  }

  return (
    <div className="chat">
      <div
        className="chat__list"
        ref={listRef}
        role="log"
        aria-live="polite"
        aria-label="Nachrichten"
        onScroll={(e) => { const el = e.currentTarget; stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}
      >
        {hasOlder && <button type="button" className="btn chat__older" onClick={older}>Ältere Nachrichten laden</button>}
        {messages.length === 0 && <p className="muted" style={{ textAlign: "center" }}>Noch keine Nachrichten. Schreib die erste!</p>}
        {messages.map((m, i) => {
          const mine = m.sender_id === userId;
          const showDay = i === 0 || dayKey(m.created_at) !== dayKey(messages[i - 1].created_at);
          const quoted = m.reply_to ? byId.get(m.reply_to) : null;
          const kind = attachmentKind(m.attachment_mime);
          return (
            <div key={m.id}>
              {showDay && <p className="chat__day">{dayFmt.format(new Date(m.created_at))}</p>}
              <article className={`msg${mine ? " msg--mine" : ""}${m.deleted_at ? " msg--deleted" : ""}`} aria-label={`Nachricht von ${nameOf(m.sender_id)}`}>
                {!mine && <span className="msg__sender">{nameOf(m.sender_id)}</span>}
                {quoted && (
                  <div className="msg__quote">
                    <strong>{nameOf(quoted.sender_id)}</strong>
                    <span>{quoted.deleted_at ? "Nachricht gelöscht" : quoted.body || `📎 ${quoted.attachment_name ?? "Datei"}`}</span>
                  </div>
                )}
                {m.reply_to && !quoted && <div className="msg__quote"><span>Zitierte Nachricht (ältere Nachricht)</span></div>}
                {m.deleted_at ? <p className="msg__body"><em>Nachricht gelöscht</em></p> : (
                  <>
                    {m.attachment_path && m.url && kind === "bild" && (
                      <a href={m.url} target="_blank" rel="noreferrer">
                        {/* eslint-disable-next-line @next/next/no-img-element -- kurzlebige, signierte Links aus dem privaten Speicher */}
                        <img className="msg__img" src={m.url} alt={m.attachment_name ?? "Bild"} />
                      </a>
                    )}
                    {m.attachment_path && m.url && kind === "audio" && <audio className="msg__audio" controls preload="metadata" src={m.url} aria-label={m.attachment_name ?? "Sprachnachricht"} />}
                    {m.attachment_path && m.url && kind === "video" && <video className="msg__img" controls preload="metadata" src={m.url} />}
                    {m.attachment_path && m.url && kind === "datei" && (
                      <a className="msg__file" href={m.url} target="_blank" rel="noreferrer" download={m.attachment_name ?? undefined}>📎 {m.attachment_name} <span className="muted">{formatSize(m.attachment_size)}</span></a>
                    )}
                    {m.attachment_path && !m.url && <p className="muted">📎 {m.attachment_name} (nicht verfügbar)</p>}
                    {m.body && <p className="msg__body">{m.body}</p>}
                  </>
                )}
                <footer className="msg__meta">
                  <time dateTime={m.created_at}>{timeFmt.format(new Date(m.created_at))}</time>
                  {m.edited_at && !m.deleted_at && <span> · bearbeitet</span>}
                  {!m.deleted_at && (
                    <span className="msg__actions">
                      <button type="button" onClick={() => { setReplyTo(m); setEditing(null); inputRef.current?.focus(); }}>Zitieren</button>
                      {mine && <button type="button" onClick={() => { setEditing(m); setReplyTo(null); setBody(m.body); inputRef.current?.focus(); }}>Bearbeiten</button>}
                      {(mine || canModerate) && <button type="button" onClick={() => remove(m)}>Löschen</button>}
                    </span>
                  )}
                </footer>
              </article>
            </div>
          );
        })}
      </div>

      <form className="chat__composer" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        {!live && <p className="muted chat__hint">Live-Verbindung wird aufgebaut … neue Nachrichten erscheinen spätestens nach 20 Sekunden.</p>}
        {error && <p role="alert" className="notice notice--error">{error}</p>}
        {(replyTo || editing) && (
          <div className="chat__context">
            <span>{editing ? "Nachricht bearbeiten" : `Antwort auf ${nameOf(replyTo!.sender_id)}: „${(replyTo!.body || replyTo!.attachment_name || "").slice(0, 60)}“`}</span>
            <button type="button" className="btn" onClick={() => { setReplyTo(null); if (editing) { setEditing(null); setBody(""); } }}>Abbrechen</button>
          </div>
        )}
        {file && (
          <div className="chat__context">
            <span>📎 {file.name} ({formatSize(file.size)})</span>
            <button type="button" className="btn" onClick={() => { setFile(null); if (fileRef.current) fileRef.current.value = ""; }}>Entfernen</button>
          </div>
        )}
        {suggestions.length > 0 && (
          <ul className="chat__mentions" aria-label="Personen erwähnen">
            {suggestions.map((s) => <li key={s.id}><button type="button" onClick={() => pickMention(s.name)}>@{s.name}</button></li>)}
          </ul>
        )}
        <div className="chat__row">
          {!editing && (
            <>
              <input ref={fileRef} type="file" id="chat-file" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              <button type="button" className="btn chat__icon" onClick={() => fileRef.current?.click()} aria-label="Datei oder Bild anhängen" title="Datei anhängen" disabled={recording}>📎</button>
              <button type="button" className={`btn chat__icon${recording ? " is-recording" : ""}`} onClick={toggleRecording}
                aria-label={recording ? "Aufnahme beenden und senden" : "Sprachnachricht aufnehmen"} title="Sprachnachricht" disabled={busy}>
                {recording ? `■ ${recSeconds}s` : "🎤"}
              </button>
            </>
          )}
          <label htmlFor="chat-input" className="sr-only">Nachricht</label>
          <textarea
            id="chat-input" ref={inputRef} rows={1} maxLength={4000} value={body} placeholder="Nachricht schreiben … (@Name erwähnt jemanden)"
            onChange={(e) => { setBody(e.target.value); setCaret(e.target.selectionStart ?? e.target.value.length); }}
            onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(); } }}
            disabled={recording}
          />
          <button type="submit" className="btn btn--primary" disabled={busy || recording || (!body.trim() && !file)}>
            {busy ? "…" : editing ? "Speichern" : "Senden"}
          </button>
        </div>
      </form>
    </div>
  );
}
