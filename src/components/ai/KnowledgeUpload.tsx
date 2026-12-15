"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { importKnowledge } from "@/app/ki/wissen/actions";
import { safeFileName } from "@/lib/chat";
import { browserClient } from "@/lib/supabase/browser";

const TYPES: Record<string, string> = { pdf: "application/pdf", txt: "text/plain", md: "text/markdown", csv: "text/csv" };

/** Anleitung hochladen: Datei direkt in den privaten Speicher, dann liest der Server den Text aus. */
export function KnowledgeUpload({ supabaseUrl, supabaseKey }: { supabaseUrl: string; supabaseKey: string }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const f = fileRef.current?.files?.[0];
    const title = titleRef.current?.value.trim() ?? "";
    if (!f) { setMsg({ ok: false, text: "Bitte eine Datei wählen." }); return; }
    const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
    const mime = TYPES[ext] ?? (Object.values(TYPES).includes(f.type) ? f.type : "");
    if (!mime) { setMsg({ ok: false, text: "Nur PDF, TXT, MD oder CSV." }); return; }
    if (f.size > 20 * 1024 * 1024) { setMsg({ ok: false, text: "Die Datei ist größer als 20 MB." }); return; }
    setMsg(null);
    start(async () => {
      const path = `${crypto.randomUUID()}/${safeFileName(f.name)}`;
      const { error } = await browserClient(supabaseUrl, supabaseKey).storage.from("knowledge").upload(path, f, { contentType: mime });
      if (error) { setMsg({ ok: false, text: `Hochladen fehlgeschlagen: ${error.message}` }); return; }
      const r = await importKnowledge({ path, title: title || f.name.replace(/\.[^.]+$/, ""), mime, size: f.size });
      setMsg({ ok: r.ok, text: r.message });
      if (r.ok) { if (fileRef.current) fileRef.current.value = ""; if (titleRef.current) titleRef.current.value = ""; router.refresh(); }
    });
  }

  return (
    <form className="form" onSubmit={submit}>
      <div className="form__row">
        <div className="field">
          <label htmlFor="kn-file">Datei (PDF oder Text, bis 20 MB)</label>
          <input id="kn-file" ref={fileRef} type="file" accept=".pdf,.txt,.md,.csv,application/pdf,text/plain" required />
        </div>
        <div className="field">
          <label htmlFor="kn-title">Titel (optional)</label>
          <input id="kn-title" ref={titleRef} maxLength={120} placeholder="z. B. Anleitung Mischpult X32" />
        </div>
      </div>
      <div className="form__actions">
        <button type="submit" className="btn btn--primary" disabled={pending}>{pending ? "Wird gelesen …" : "Hochladen"}</button>
      </div>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`notice ${msg.ok ? "notice--ok" : "notice--error"}`}>{msg.text}</p>}
    </form>
  );
}
