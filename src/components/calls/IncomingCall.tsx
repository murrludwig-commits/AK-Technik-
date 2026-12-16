"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { browserClient } from "@/lib/supabase/browser";
import type { CallInfo } from "@/lib/calls";
import { declineCall, getCallState } from "@/app/anrufe/actions";
import { useRingtone } from "./useRingtone";

/** Klingelt es? Zeigt überall in der App ein Fenster zum Annehmen oder Ablehnen. */
export function IncomingCall({ me, supabaseUrl, supabaseKey }: { me: string; supabaseUrl: string; supabaseKey: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [call, setCall] = useState<CallInfo | null>(null);
  const onCallPage = call ? pathname === `/anruf/${call.id}` : false;
  useRingtone(Boolean(call) && !onCallPage);

  const check = useCallback(async (callId: string) => {
    const r = await getCallState(callId);
    if (!r.ok) return;
    const mine = r.data.participants.find((p) => p.id === me);
    setCall(mine?.state === "klingelt" && !r.data.ended_at ? r.data : null);
  }, [me]);

  useEffect(() => {
    const sb = browserClient(supabaseUrl, supabaseKey);
    let active = true;
    let ch: ReturnType<typeof sb.channel> | null = null;
    // Klingelt gerade etwas? (beim Laden und als Rückfallebene alle 4 s, falls Live-Meldungen ausbleiben)
    const poll = async () => {
      if (!active || document.visibilityState !== "visible") return;
      const { data } = await sb.from("call_participants").select("call_id").eq("user_id", me).eq("state", "klingelt").limit(1);
      if (data?.[0]) void check(data[0].call_id as string);
      else setCall((c) => (c ? null : c));
    };
    void (async () => {
      const { data } = await sb.auth.getSession();
      if (data.session) await sb.realtime.setAuth(data.session.access_token);
      if (!active) return;
      ch = sb.channel(`anrufe-${me}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "call_participants", filter: `user_id=eq.${me}` }, (payload) => {
          const row = (payload.new ?? {}) as { call_id?: string };
          if (row.call_id) void check(row.call_id);
        })
        .subscribe();
      void poll();
    })();
    const timer = setInterval(poll, 4000);
    return () => { active = false; clearInterval(timer); if (ch) void sb.removeChannel(ch); };
  }, [me, supabaseUrl, supabaseKey, check]);

  if (!call || onCallPage) return null;
  const others = call.participants.filter((p) => p.id !== me);
  return (
    <div className="incoming-call" role="alertdialog" aria-labelledby="incoming-title" aria-describedby="incoming-desc">
      <p id="incoming-title" className="incoming-call__title">{call.video ? "Videoanruf" : "Anruf"} von {call.caller}</p>
      <p id="incoming-desc" className="muted" style={{ margin: 0 }}>
        {others.length > 1 ? `${call.title ?? "Gruppe"} · ${others.length + 1} Personen` : "Tippe auf Annehmen"}
      </p>
      <div className="incoming-call__actions">
        <button type="button" className="btn btn--primary" onClick={() => { const id = call.id; setCall(null); router.push(`/anruf/${id}?annehmen=1`); }}>Annehmen</button>
        <button type="button" className="btn btn--danger" onClick={async () => { const id = call.id; setCall(null); await declineCall(id); }}>Ablehnen</button>
      </div>
    </div>
  );
}
