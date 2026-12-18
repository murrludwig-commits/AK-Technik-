import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { Bot, Check, FileText, Image as ImageIcon, Loader2, Mic, MicOff, Paperclip, Send, ShieldAlert, Trash2, Volume2, VolumeX, X } from "lucide-react";
import { db, kvGet, kvSet } from "../../lib/db";
import { useSettings } from "../../lib/settings";
import { aiStatus, blobToAttachment, type AIAttachment, type AIMessage } from "../../lib/ai/providers";
import { IMPORTANT, askAssistant, describeAction, executeAction, type AssistantAction } from "../../lib/ai/assistant";
import { renderPdfPages } from "../../lib/files";
import { pickFiles } from "../../lib/download";
import { toastError } from "../../lib/toast";
import { useGlobalSearch, hitLink, TYPE_ICON } from "../system/CommandPalette";
import { getDictation, getTts, inArtifact, type DictationApi } from "../../lib/platform";
import { Notice, PageHeader, cx, useOnline } from "../../components/ui";

interface ChatMsg {
  id: string;
  role: "user" | "assistant";
  content: string;
  attachmentNames?: string[];
  actions?: { action: AssistantAction; state: "pending" | "done" | "rejected" | "error"; result?: string; link?: string }[];
}

type SR = { start: () => void; stop: () => void; lang: string; interimResults: boolean; continuous: boolean; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void; onerror: (e: { error: string }) => void };

function speechRecognition(): (new () => SR) | null {
  const w = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function renderMarkdown(t: string) {
  // Bewusst einfach: Absätze, Listen und **fett** – kein HTML aus KI-Antworten
  return t.split("\n").map((line, i) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g).map((p, j) => (p.startsWith("**") && p.endsWith("**") ? <strong key={j}>{p.slice(2, -2)}</strong> : <span key={j}>{p}</span>));
    if (/^\s*[-*•]\s+/.test(line)) return <li key={i} className="ml-4 list-disc">{parts.slice(0)}</li>;
    if (/^#{1,3}\s/.test(line)) return <p key={i} className="mt-2 font-semibold">{line.replace(/^#+\s/, "")}</p>;
    return line.trim() ? <p key={i}>{parts}</p> : <br key={i} />;
  });
}

export default function AssistantPage() {
  const [params] = useSearchParams();
  const focusEvent = params.get("veranstaltung") ?? undefined;
  const { settings, update } = useSettings();
  const online = useOnline();
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState("");
  const [atts, setAtts] = useState<AIAttachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; reason?: string } | null>(null);
  const [listening, setListening] = useState(false);
  const recRef = useRef<SR | null>(null);
  const [dictation, setDictation] = useState<DictationApi | null>(null);
  const dictBase = useRef("");
  const dictFinal = useRef("");
  useEffect(() => {
    void getDictation().then((d) => {
      if (!d) return;
      d.onPartial(({ text }) => setInput([dictBase.current, dictFinal.current, text].filter(Boolean).join(" ")));
      d.onFinal(({ text }) => {
        dictFinal.current = [dictFinal.current, text].filter(Boolean).join(" ");
        setInput([dictBase.current, dictFinal.current].filter(Boolean).join(" "));
      });
      d.onState(({ state }) => {
        setListening(state === "listening");
        if (state !== "listening") dictFinal.current = "";
      });
      setDictation(d);
    });
  }, []);
  const endRef = useRef<HTMLDivElement>(null);
  const events = useLiveQuery(() => db.events.toArray(), [], []);
  const focus = events.find((e) => e.id === focusEvent);
  const localHits = useGlobalSearch(!status?.ok ? input : "", 8);

  useEffect(() => {
    void kvGet<ChatMsg[]>("chat", []).then(setMsgs);
  }, []);
  useEffect(() => {
    void aiStatus("chat").then(setStatus);
  }, [online]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
    if (msgs.length) void kvSet("chat", msgs.slice(-60));
  }, [msgs]);

  const speak = async (text: string) => {
    if (!settings.ai.speechOutput) return;
    const clean = text.replace(/[*#`]/g, "").slice(0, 2000);
    if (inArtifact()) {
      const t = await getTts();
      if (t) t.speak(clean, { language: "de" }).catch(() => {});
      return;
    }
    if (!("speechSynthesis" in window)) return;
    const u = new SpeechSynthesisUtterance(text.replace(/[*#`]/g, "").slice(0, 1200));
    u.lang = "de-DE";
    const v = speechSynthesis.getVoices().find((x) => x.lang.startsWith("de"));
    if (v) u.voice = v;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  };

  const runAction = async (msgId: string, idx: number) => {
    const m = msgs.find((x) => x.id === msgId);
    const a = m?.actions?.[idx];
    if (!a) return;
    try {
      const r = await executeAction(a.action);
      setMsgs((list) => list.map((x) => (x.id === msgId ? { ...x, actions: x.actions!.map((y, i) => (i === idx ? { ...y, state: "done", result: r.text, link: r.link } : y)) } : x)));
    } catch (e) {
      setMsgs((list) => list.map((x) => (x.id === msgId ? { ...x, actions: x.actions!.map((y, i) => (i === idx ? { ...y, state: "error", result: e instanceof Error ? e.message : String(e) } : y)) } : x)));
    }
  };

  const send = async () => {
    const text = input.trim();
    if (!text && !atts.length) return;
    const userMsg: ChatMsg = { id: crypto.randomUUID(), role: "user", content: text, attachmentNames: atts.map((a) => a.name) };
    const next = [...msgs, userMsg];
    setMsgs(next);
    setInput("");
    const sentAtts = atts;
    setAtts([]);
    if (!status?.ok) {
      setMsgs((l) => [...l, { id: crypto.randomUUID(), role: "assistant", content: `KI nicht verfügbar: ${status?.reason ?? "unbekannt"}\n\nEs wurde nichts von einer KI verarbeitet. Die lokale Suche unten funktioniert weiterhin.` }]);
      return;
    }
    setBusy(true);
    try {
      const history: AIMessage[] = next.slice(-16).map((m, i, arr) => ({
        role: m.role,
        content: m.role === "assistant" && m.actions?.length ? `${m.content}\n[Aktionen: ${m.actions.map((a) => `${describeAction(a.action, events)} → ${a.state}`).join("; ")}]` : m.content,
        attachments: i === arr.length - 1 ? sentAtts : undefined,
      }));
      const turn = await askAssistant(history, focusEvent);
      const auto = settings.ai.confirmMode === "important";
      const msg: ChatMsg = {
        id: crypto.randomUUID(),
        role: "assistant",
        content: turn.reply,
        actions: turn.actions.map((action) => ({ action, state: "pending" as const })),
      };
      setMsgs((l) => [...l, msg]);
      speak(turn.reply);
      // Normale, rückgängig machbare Aktionen selbstständig ausführen
      for (let i = 0; i < turn.actions.length; i++) {
        const a = turn.actions[i];
        if (auto && !IMPORTANT.includes(a.type)) {
          try {
            const r = await executeAction(a);
            msg.actions![i] = { action: a, state: "done", result: r.text, link: r.link };
          } catch (e) {
            msg.actions![i] = { action: a, state: "error", result: e instanceof Error ? e.message : String(e) };
          }
        }
      }
      setMsgs((l) => l.map((x) => (x.id === msg.id ? { ...msg } : x)));
    } catch (e) {
      toastError(e, "KI-Assistent");
      setMsgs((l) => [...l, { id: crypto.randomUUID(), role: "assistant", content: `Fehler: ${e instanceof Error ? e.message : String(e)}\n\nEs wurde nichts verändert.` }]);
    } finally {
      setBusy(false);
    }
  };

  const attach = async () => {
    const files = await pickFiles("image/*,application/pdf", true);
    const out: AIAttachment[] = [];
    for (const f of files) {
      if (f.type === "application/pdf" && f.size > 20 * 1024 * 1024) {
        const pages = await renderPdfPages(f, 6);
        for (const [i, p] of pages.entries()) out.push({ kind: "image", mime: "image/png", data: p.split(",")[1], name: `${f.name} S.${i + 1}` });
      } else out.push(await blobToAttachment(f, f.name));
    }
    setAtts((a) => [...a, ...out]);
  };

  const toggleMic = () => {
    if (dictation) {
      if (listening) {
        void dictation.stop();
        return;
      }
      dictBase.current = input;
      dictation.start().catch((e: { code?: string }) => {
        setListening(false);
        if (e?.code === "not_granted") setDictation(null);
      });
      return;
    }
    const R = speechRecognition();
    if (!R) return;
    if (listening) {
      recRef.current?.stop();
      return;
    }
    const rec = new R();
    rec.lang = "de-DE";
    rec.interimResults = true;
    rec.continuous = false;
    const base = input;
    rec.onresult = (e) => {
      let t = "";
      for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript;
      setInput((base ? base + " " : "") + t);
    };
    rec.onend = () => setListening(false);
    rec.onerror = (e) => {
      setListening(false);
      if (e.error !== "aborted") toastError(new Error(e.error === "not-allowed" ? "Mikrofonzugriff verweigert" : e.error === "network" ? "Spracherkennung benötigt eine Internetverbindung" : e.error), "Spracheingabe");
    };
    recRef.current = rec;
    rec.start();
    setListening(true);
  };

  const suggestions = focus
    ? ["Fasse diese Veranstaltung zusammen", "Welche Angaben fehlen noch?", "Erstelle eine Technik-Checkliste als Dokument", "Setze eine Erinnerung eine Woche vorher"]
    : ["Welche Veranstaltungen stehen diesen Monat an?", "Lege für den 14. März ein Frühlingskonzert in der Aula an, 18–21 Uhr", "Finde Fehler oder Lücken in meinen Planungen", "Welche Veranstaltungen sind noch in der Vorbereitung?"];

  return (
    <div className="flex h-[calc(100dvh-9rem)] flex-col lg:h-[calc(100dvh-6.5rem)]">
      <PageHeader
        title="KI-Assistent"
        subtitle={focus ? `Kontext: ${focus.name}` : "Fragen stellen, Aufgaben erledigen lassen, Dateien analysieren"}
        icon={<Bot size={22} />}
        actions={
          <>
            <button className={cx("btn-ghost", settings.ai.speechOutput && "text-brand-600")} onClick={() => update({ ai: { ...settings.ai, speechOutput: !settings.ai.speechOutput } })} title="Sprachausgabe">
              {settings.ai.speechOutput ? <Volume2 size={16} /> : <VolumeX size={16} />} Vorlesen
            </button>
            <button className="btn-ghost" onClick={() => { setMsgs([]); void kvSet("chat", []); }}>
              <Trash2 size={16} /> Verlauf leeren
            </button>
          </>
        }
      />
      {status && !status.ok && (
        <Notice kind={online ? "warning" : "offline"} className="mb-3">
          {status.reason} {online ? <Link to="/einstellungen#ki" className="font-medium underline">Jetzt einrichten</Link> : "Lokale Suche und alle Bearbeitungsfunktionen bleiben verfügbar."}
        </Notice>
      )}
      <Notice kind="info" className="mb-3">
        {settings.ai.confirmMode === "important"
          ? "Die KI führt normale Änderungen selbst aus (rückgängig machbar im Verlauf). Löschen und Archivieren musst du bestätigen."
          : "Jede KI-Aktion muss von dir bestätigt werden (Einstellungen → KI)."}
      </Notice>

      <div className="card scroll-thin flex-1 space-y-4 overflow-y-auto p-4">
        {msgs.length === 0 && (
          <div className="py-8 text-center">
            <Bot size={40} className="mx-auto text-brand-500" />
            <p className="mt-3 text-sm text-slate-500">Was soll ich für dich erledigen?</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {suggestions.map((s) => (
                <button key={s} className="chip px-3 py-1.5 hover:bg-brand-100 dark:hover:bg-brand-500/20" onClick={() => setInput(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {msgs.map((m) => (
          <div key={m.id} className={cx("flex", m.role === "user" ? "justify-end" : "justify-start")}>
            <div className={cx("max-w-[85%] space-y-1 rounded-2xl px-4 py-2.5 text-sm", m.role === "user" ? "bg-gradient-to-br from-navy-600 to-brand-600 text-white" : "bg-slate-100 dark:bg-white/5")}>
              {renderMarkdown(m.content)}
              {m.attachmentNames?.length ? <div className="text-xs opacity-80">📎 {m.attachmentNames.join(", ")}</div> : null}
              {m.actions?.map((a, i) => (
                <div key={i} className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 dark:border-white/10 dark:bg-navy-900 dark:text-slate-200">
                  {IMPORTANT.includes(a.action.type) && <ShieldAlert size={14} className="text-amber-500" />}
                  <span className="flex-1">{describeAction(a.action, events)}</span>
                  {a.state === "pending" && (
                    <>
                      <button className="btn-primary min-h-7 px-2 text-xs" onClick={() => runAction(m.id, i)}><Check size={12} /> Ausführen</button>
                      <button className="btn-ghost min-h-7 px-2 text-xs" onClick={() => setMsgs((l) => l.map((x) => (x.id === m.id ? { ...x, actions: x.actions!.map((y, j) => (j === i ? { ...y, state: "rejected" } : y)) } : x)))}><X size={12} /> Ablehnen</button>
                    </>
                  )}
                  {a.state === "done" && (
                    <span className="text-emerald-600">
                      ✓ {a.result} {a.link && <Link to={a.link} className="ml-1 underline">öffnen</Link>} · <Link to="/verlauf" className="underline">rückgängig</Link>
                    </span>
                  )}
                  {a.state === "rejected" && <span className="text-slate-500">abgelehnt</span>}
                  {a.state === "error" && <span className="text-red-600">Fehler: {a.result}</span>}
                </div>
              ))}
            </div>
          </div>
        ))}
        {busy && (
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <Loader2 size={16} className="animate-spin" /> Die KI arbeitet…
          </div>
        )}
        {!status?.ok && input.trim() && localHits.length > 0 && (
          <div className="rounded-xl border border-slate-200 p-3 dark:border-white/10">
            <div className="label">Lokale Suchtreffer (offline verfügbar)</div>
            {localHits.map((h) => (
              <Link key={h.type + h.id} to={hitLink(h)} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50 dark:hover:bg-white/5">
                <span className="text-brand-600">{TYPE_ICON[h.type]}</span> {h.title} <span className="text-xs text-slate-500">{h.sub}</span>
              </Link>
            ))}
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div className="mt-3">
        {atts.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-2">
            {atts.map((a, i) => (
              <span key={i} className="chip">
                {a.kind === "pdf" ? <FileText size={12} /> : <ImageIcon size={12} />} {a.name}
                <button onClick={() => setAtts(atts.filter((_, j) => j !== i))}><X size={12} /></button>
              </span>
            ))}
          </div>
        )}
        <div className="card flex items-end gap-2 p-2">
          <button className="icon-btn" onClick={attach} title="Bild oder PDF anhängen"><Paperclip size={19} /></button>
          {dictation || (!inArtifact() && speechRecognition()) ? (
            <button className={cx("icon-btn", listening && "bg-red-100 text-red-600 dark:bg-red-500/20")} onClick={toggleMic} title="Spracheingabe">
              {listening ? <MicOff size={19} /> : <Mic size={19} />}
            </button>
          ) : (
            <span className="icon-btn opacity-40" title="Spracheingabe wird von diesem Browser nicht unterstützt"><MicOff size={19} /></span>
          )}
          <textarea
            className="max-h-40 min-h-10 flex-1 resize-none bg-transparent px-2 py-2 outline-none"
            rows={1}
            placeholder={listening ? "Ich höre zu…" : "Nachricht an die KI…"}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <button className="btn-primary" onClick={send} disabled={busy || (!input.trim() && !atts.length)}>
            <Send size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
