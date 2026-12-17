"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { askAkInfo, decideProposal, deleteConversation, deviceCommand, deviceSaveAnswer, deviceStart, getAiMode, listConversations, loadConversation } from "@/app/ki/actions";
import { AiError, PROVIDER_NAMES, askDevice, commandFrom, type Access } from "@/lib/ai/device";
import { isStored, loadAccess, saveAccess } from "@/lib/ai/device/secret";
import { DeviceKeyPanel } from "./DeviceKeyPanel";
import { runSound } from "@/lib/signalpult";
import type { AiStatus, AskResult, ChatMessage, ChatProposal } from "@/lib/ai/types";
import { speak, useSpeechInput } from "./useSpeech";

const SUGGESTIONS = ["Welche Geräte sind defekt?", "Was steht diese Woche an?", "Sind die Funkmikrofone am Freitag frei?", "Lege für Freitag 13:15 eine Teambesprechung an"];
const timeFmt = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

/** Einfache, sichere Formatierung: **fett** und Aufzählungen, sonst reiner Text. */
function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split("\n").map((line, i) => {
        const bullet = /^\s*[-*•]\s+/.test(line);
        const content = line.replace(/^\s*[-*•]\s+/, "");
        const parts = content.split(/(\*\*[^*]+\*\*)/g).map((p, j) => (p.startsWith("**") && p.endsWith("**") ? <strong key={j}>{p.slice(2, -2)}</strong> : <span key={j}>{p}</span>));
        return <div key={i} className={bullet ? "ai-li" : undefined}>{parts.length ? parts : " "}</div>;
      })}
    </>
  );
}

export function AkInfoChat({ initialStatus, name, compact = false, isManager = false }: { initialStatus: AiStatus; name: string; compact?: boolean; isManager?: boolean }) {
  const [status, setStatus] = useState<AiStatus>(initialStatus);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [proposals, setProposals] = useState<ChatProposal[]>([]);
  const [input, setInput] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<{ text: string; kind: AskResult["errorKind"] } | null>(null);
  const [pending, startTransition] = useTransition();
  const [deciding, startDecide] = useTransition();
  const [readAloud, setReadAloud] = useState(false);
  const [history, setHistory] = useState<{ id: string; title: string; updated_at: string }[] | null>(null);
  const [mode, setMode] = useState<"geraet" | "befehle" | "ki" | null>(null);
  const [access, setAccess] = useState<Access | null>(null);
  const [showKey, setShowKey] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Gespeicherte Einstellung erst im Browser lesbar.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReadAloud(localStorage.getItem("akinfo-vorlesen") === "1");
  }, []);
  useEffect(() => {
    let alive = true;
    void (async () => {
      const [m, a] = await Promise.all([getAiMode(), loadAccess()]);
      if (!alive) return;
      setMode(m);
      setAccess(a);
    })();
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, proposals, pending]);

  const send = useCallback(
    (textArg?: string) => {
      const q = (textArg ?? input).trim();
      if ((!q && !file) || pending) return;
      const fd = new FormData();
      fd.set("text", q);
      if (conversationId) fd.set("conversation_id", conversationId);
      if (file) fd.set("file", file);
      setMessages((m) => [...m, { id: `u${Date.now()}`, role: "user", text: `${file ? `📎 ${file.name}\n` : ""}${q}`.trim() }]);
      setInput("");
      setFile(null);
      setError(null);
      startTransition(async () => {
        /** Ergebnis anzeigen (Antworten, Vorschläge, Sound, Vorlesen). */
        const apply = async (r: AskResult) => {
          if (r.conversationId) setConversationId(r.conversationId);
          if (r.status) setStatus(r.status);
          setMessages((m) => [...m, ...r.messages.map((x) => ({ ...x, id: `${x.id}-${Date.now()}` }))]);
          setProposals((p) => [...p, ...r.proposals]);
          if (!r.ok) setError({ text: r.error ?? "Unbekannter Fehler", kind: r.errorKind });
          let lastAnswer = r.messages.filter((x) => x.role === "assistant").pop();
          if (r.sound) {
            // Signalpult-Befehl direkt aus dem Browser senden
            const out = await runSound(r.sound.code, r.sound.action);
            lastAnswer = { id: `s${Date.now()}`, role: "assistant", text: out.text };
            setMessages((m) => [...m, lastAnswer!]);
          }
          if (readAloud && lastAnswer) speak(lastAnswer.text);
        };

        // Anhänge: klassischer Weg (in der Betriebsart „geraet“ beantwortet der Server mit festen Befehlen)
        if (file) return apply(await askAkInfo(fd));

        const st = await deviceStart(q, conversationId);
        if (st.error) { setError({ text: st.error, kind: st.error.includes("ausgeschaltet") ? "off" : "other" }); return; }
        setMode(st.mode);
        if (st.mode !== "geraet") return apply(await askAkInfo(fd));
        const conv = st.conversationId!;
        setConversationId(conv);

        // Haupt-KI: eigener Schlüssel auf dem Gerät. Klappt das nicht, übernehmen die festen Befehle.
        const acc = await loadAccess();
        if (!acc) {
          return apply(await deviceCommand(q, conv, messages.length === 0 ? "ℹ️ Ohne eigenen KI-Schlüssel antworte ich mit den festen Befehlen. Unter „Schlüssel“ kannst du einen eintragen." : undefined));
        }
        let usedModel = acc.model ?? "";
        try {
          const answer = await askDevice(acc, st.system!, st.history ?? [], undefined, (m) => { usedModel = m; });
          if (usedModel && usedModel !== acc.model) {
            const next = { ...acc, model: usedModel };
            await saveAccess(next, await isStored());
            setAccess(next);
          }
          const cmd = commandFrom(answer);
          if (cmd) {
            // Die KI hat einen App-Befehl formuliert – der Server führt ihn mit deinen Rechten aus (mit Bestätigung)
            setMessages((m) => [...m, { id: `n${Date.now()}`, role: "note", text: `🤖 → Befehl: ${cmd}` }]);
            return apply(await deviceCommand(cmd, conv));
          }
          await apply({ ok: true, conversationId: conv, messages: [{ id: `k${Date.now()}`, role: "assistant", text: answer }], proposals: [] });
          const saved = await deviceSaveAnswer(conv, answer, acc.provider, usedModel);
          if (saved.error) setError({ text: `Antwort nicht im Verlauf gespeichert: ${saved.error}`, kind: "other" });
        } catch (e) {
          const why = e instanceof AiError ? e.message : "Keine Verbindung zur KI.";
          await apply(await deviceCommand(q, conv, `⚠️ Die KI (${PROVIDER_NAMES[acc.provider]}) konnte nicht antworten: ${why}\nDie festen Befehle haben übernommen:`));
        }
      });
    },
    [input, file, pending, conversationId, readAloud, messages.length],
  );

  const speech = useSpeechInput(useCallback((t: string) => send(t), [send]));

  function decide(id: string, accept: boolean) {
    startDecide(async () => {
      const r = await decideProposal(id, accept);
      if ("error" in r) setError({ text: r.error, kind: "other" });
      else setProposals((p) => p.map((x) => (x.id === id ? r : x)));
    });
  }

  function newChat() {
    setConversationId(null);
    setMessages([]);
    setProposals([]);
    setError(null);
    setHistory(null);
  }

  async function openHistory() {
    setHistory(await listConversations());
  }

  async function openConversation(id: string) {
    const r = await loadConversation(id);
    setConversationId(id);
    setMessages(r.messages);
    setProposals(r.proposals);
    setHistory(null);
    setError(null);
  }

  const remaining = status.remaining;
  const blocked = !status.enabled || status.quota_blocked || (remaining !== null && remaining <= 0);
  const warn =
    !status.enabled ? { cls: "notice--error", text: `${name} ist derzeit ausgeschaltet.` }
    : status.quota_blocked ? { cls: "notice--error", text: `Das KI-Kontingent beim KI-Anbieter ist aufgebraucht – ${name} ist bis ${status.quota_until ? timeFmt.format(new Date(status.quota_until)) : "später"} Uhr gesperrt.` }
    : remaining !== null && remaining <= 0 ? { cls: "notice--error", text: `Dein Tageslimit von ${status.limit} Anfragen ist erreicht. Morgen geht es weiter.` }
    : status.busy ? { cls: "notice--info", text: `${name} wird gerade von jemand anderem benutzt${status.busy_until ? ` (frei ab ca. ${timeFmt.format(new Date(status.busy_until))} Uhr)` : ""}.` }
    : remaining !== null && remaining <= 2 ? { cls: "notice--info", text: `Achtung: Heute noch ${remaining} ${remaining === 1 ? "Anfrage" : "Anfragen"} übrig.` }
    : null;

  return (
    <div className={`ai-chat${compact ? " ai-chat--compact" : ""}`}>
      <div className="ai-chat__bar">
        {mode === "geraet" ? (
          <span className="ai-chip" title="Haupt-KI mit eigenem Schlüssel">{access ? `KI: ${PROVIDER_NAMES[access.provider]}` : "Feste Befehle (kein Schlüssel)"}</span>
        ) : (
          <span className="ai-chip" title="Anfragen heute">{remaining === null ? "unbegrenzt" : `${remaining} von ${status.limit} übrig`}</span>
        )}
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
          {mode === "geraet" && <button type="button" className="ai-tool" aria-expanded={showKey} onClick={() => setShowKey((v) => !v)}>Schlüssel</button>}
          <button type="button" className="ai-tool" onClick={openHistory}>Verlauf</button>
          <button type="button" className="ai-tool" onClick={newChat}>Neu</button>
          <label className="ai-tool" style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
            <input type="checkbox" checked={readAloud} onChange={(e) => { setReadAloud(e.target.checked); localStorage.setItem("akinfo-vorlesen", e.target.checked ? "1" : "0"); }} />
            Vorlesen
          </label>
          {isManager && <Link className="ai-tool" href="/ki/einstellungen">Einstellungen</Link>}
        </div>
      </div>

      {showKey && mode === "geraet" && (
        <div className="ai-history" role="dialog" aria-label="Eigener KI-Schlüssel">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <strong>Eigener KI-Schlüssel</strong>
            <button type="button" className="ai-tool" onClick={() => setShowKey(false)}>Schließen</button>
          </div>
          <DeviceKeyPanel onChange={setAccess} />
        </div>
      )}

      {history && (
        <div className="ai-history" role="dialog" aria-label="Gesprächsverlauf">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <strong>Verlauf</strong>
            <button type="button" className="ai-tool" onClick={() => setHistory(null)}>Schließen</button>
          </div>
          {history.length === 0 && <p className="muted" style={{ margin: 0 }}>Noch keine Gespräche.</p>}
          <ul className="list">
            {history.map((h) => (
              <li key={h.id} className="list__row">
                <button type="button" className="ai-link" onClick={() => openConversation(h.id)}>{h.title}</button>
                <button type="button" className="ai-tool" aria-label={`Gespräch „${h.title}“ löschen`} onClick={async () => { await deleteConversation(h.id); setHistory((x) => x?.filter((y) => y.id !== h.id) ?? null); if (h.id === conversationId) newChat(); }}>Löschen</button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="ai-chat__log" aria-live="polite">
        {messages.length === 0 && !pending && (
          <div className="ai-welcome">
            <p style={{ margin: 0, fontSize: 15 }}>Hallo! Ich bin <strong>{name}</strong>. Frag mich zu Inventar, Aufträgen und Terminen – oder lass mich etwas vorbereiten.</p>
            <div className="ai-suggestions">
              {SUGGESTIONS.map((s) => <button key={s} type="button" className="ai-suggestion" onClick={() => send(s)} disabled={blocked}>{s}</button>)}
            </div>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={m.id} className={`ai-msg ai-msg--${m.role}`}>
            {m.role === "note" ? <span>{m.text}</span> : <Rich text={m.text} />}
            {m.choices && m.choices.length > 0 && i === messages.length - 1 && !pending && (
              <div className="ai-choices" role="group" aria-label="Antwort auswählen">
                {m.choices.map((c, k) => <button key={c} type="button" className="ai-suggestion" style={{ ["--i" as string]: k }} onClick={() => send(c)} disabled={blocked}>{c}</button>)}
              </div>
            )}
          </div>
        ))}
        {proposals.map((p) => (
          <div key={p.id} className={`ai-proposal ai-proposal--${p.status}`}>
            <span className="ai-proposal__label">{p.status === "vorgeschlagen" ? "Vorschlag – bitte bestätigen" : p.status === "ausgefuehrt" ? "Ausgeführt" : p.status === "abgelehnt" ? "Abgelehnt" : "Fehlgeschlagen"}</span>
            <span style={{ whiteSpace: "pre-line" }}>{p.summary}</span>
            {p.message && p.status !== "vorgeschlagen" && <span className="muted" style={{ fontSize: 13 }}>{p.message}</span>}
            {p.link && p.status === "ausgefuehrt" && <Link href={p.link}>Öffnen</Link>}
            {p.status === "vorgeschlagen" && (
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" className="btn btn--primary btn--small" disabled={deciding} onClick={() => decide(p.id, true)}>Bestätigen</button>
                <button type="button" className="btn btn--small" disabled={deciding} onClick={() => decide(p.id, false)}>Ablehnen</button>
              </div>
            )}
          </div>
        ))}
        {pending && (
          <div className="ai-msg ai-msg--assistant ai-typing" role="status" aria-label={`${name} denkt nach`}>
            <span className="ai-typing__dot" /><span className="ai-typing__dot" /><span className="ai-typing__dot" />
            <span className="ai-typing__text">{name} denkt nach</span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {warn && <p role="status" className={`notice ${warn.cls}`} style={{ margin: "0 12px" }}>{warn.text}</p>}
      {error && error.kind === "other" && <p role="alert" className="notice notice--error" style={{ margin: "0 12px" }}>{error.text}</p>}
      {speech.error && <p role="alert" className="notice notice--error" style={{ margin: "0 12px" }}>{speech.error}</p>}

      <form className="ai-chat__input" onSubmit={(e) => { e.preventDefault(); send(); }}>
        {file && (
          <div className="ai-file">📎 {file.name} <button type="button" className="ai-tool" onClick={() => setFile(null)} aria-label="Anhang entfernen">×</button></div>
        )}
        <div className="ai-chat__row">
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <button type="button" className="ai-icon-btn" aria-label="Bild oder PDF anhängen" onClick={() => fileRef.current?.click()} disabled={blocked}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M21 11l-9 9a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8" /></svg>
          </button>
          <label className="sr-only" htmlFor="ai-input">Nachricht an {name}</label>
          <textarea
            id="ai-input"
            className="ai-chat__text"
            rows={1}
            value={speech.listening ? speech.interim : input}
            placeholder={speech.listening ? "Ich höre zu …" : `Frag ${name} …`}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
            disabled={blocked || speech.listening}
            maxLength={4000}
          />
          {speech.supported && (
            <button
              type="button"
              className={`ai-mic${speech.listening ? " is-listening" : ""}`}
              aria-label={speech.listening ? "Zuhören beenden" : "Sprechen"}
              aria-pressed={speech.listening}
              onClick={() => (speech.listening ? speech.stop() : speech.start())}
              disabled={blocked || pending}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
            </button>
          )}
          <button type="submit" className="ai-send" aria-label="Senden" disabled={blocked || pending || (!input.trim() && !file)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M22 2 11 13M22 2l-7 20-4-9-9-4z" /></svg>
          </button>
        </div>
      </form>
    </div>
  );
}
