"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { browserClient } from "@/lib/supabase/browser";
import { formatDuration, ICE_SERVERS, PARTICIPANT_STATE_LABEL, RING_SECONDS, shouldOffer, type CallInfo } from "@/lib/calls";
import { declineCall, getCallState, joinCall, leaveCall } from "@/app/anrufe/actions";
import { useRingtone } from "@/components/calls/useRingtone";

type Phase = "eingehend" | "verbinde" | "aktiv" | "beendet" | "fehler";
type Signal =
  | { type: "hello"; from: string; to?: string }
  | { type: "offer" | "answer"; from: string; to: string; sdp: RTCSessionDescriptionInit }
  | { type: "ice"; from: string; to: string; candidate: RTCIceCandidateInit }
  | { type: "bye"; from: string; to?: string };
/** Signal ohne Absender (wird beim Senden ergänzt) – für jede Variante einzeln. */
type Outgoing = Signal extends infer S ? (S extends Signal ? Omit<S, "from"> : never) : never;

/**
 * Anruf im Browser: Jedes Gerät verbindet sich direkt mit jedem anderen (WebRTC, „Mesh“).
 * Die Verbindungsdaten laufen über einen privaten Realtime-Kanal, den nur Teilnehmende nutzen dürfen.
 */
export function CallRoom({ initial, me, autoAccept, supabaseUrl, supabaseKey }: {
  initial: CallInfo; me: string; autoAccept: boolean; supabaseUrl: string; supabaseKey: string;
}) {
  const [info, setInfo] = useState(initial);
  const myState = info.participants.find((p) => p.id === me)?.state;
  const [phase, setPhase] = useState<Phase>(() =>
    initial.ended_at ? "beendet" : myState === "klingelt" && !autoAccept ? "eingehend" : "verbinde");
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [camOn, setCamOn] = useState(initial.video);
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [remotes, setRemotes] = useState<Record<string, MediaStream>>({});
  const [conn, setConn] = useState<Record<string, RTCPeerConnectionState>>({});
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const pcs = useRef(new Map<string, RTCPeerConnection>());
  const pendingIce = useRef(new Map<string, RTCIceCandidateInit[]>());
  const channel = useRef<RealtimeChannel | null>(null);
  const local = useRef<MediaStream | null>(null);
  const started = useRef(false);
  const ended = useRef(false);

  useRingtone(phase === "eingehend");

  const send = useCallback((msg: Outgoing) => {
    void channel.current?.send({ type: "broadcast", event: "signal", payload: { ...msg, from: me } });
  }, [me]);

  const closePeer = useCallback((id: string) => {
    pcs.current.get(id)?.close();
    pcs.current.delete(id);
    pendingIce.current.delete(id);
    setRemotes((r) => { const n = { ...r }; delete n[id]; return n; });
    setConn((c) => { const n = { ...c }; delete n[id]; return n; });
  }, []);

  const cleanup = useCallback(() => {
    for (const id of [...pcs.current.keys()]) closePeer(id);
    local.current?.getTracks().forEach((t) => t.stop());
    local.current = null;
    setLocalStream(null);
    if (channel.current) void browserClient(supabaseUrl, supabaseKey).removeChannel(channel.current);
    channel.current = null;
  }, [closePeer, supabaseUrl, supabaseKey]);

  const getPc = useCallback((other: string) => {
    let pc = pcs.current.get(other);
    if (pc && (pc.connectionState === "failed" || pc.connectionState === "closed")) { closePeer(other); pc = undefined; }
    if (pc) return pc;
    pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    local.current?.getTracks().forEach((t) => pc!.addTrack(t, local.current!));
    pc.ontrack = (e) => setRemotes((r) => ({ ...r, [other]: e.streams[0] ?? new MediaStream([e.track]) }));
    pc.onicecandidate = (e) => { if (e.candidate) send({ type: "ice", to: other, candidate: e.candidate.toJSON() }); };
    pc.onconnectionstatechange = () => setConn((c) => ({ ...c, [other]: pc!.connectionState }));
    pcs.current.set(other, pc);
    return pc;
  }, [closePeer, send]);

  const flushIce = useCallback(async (other: string) => {
    const pc = pcs.current.get(other);
    const list = pendingIce.current.get(other) ?? [];
    pendingIce.current.delete(other);
    for (const c of list) await pc?.addIceCandidate(c).catch(() => undefined);
  }, []);

  const handle = useCallback(async (msg: Signal) => {
    if (msg.from === me || (msg.to && msg.to !== me) || ended.current) return;
    if (msg.type === "hello") {
      const existing = pcs.current.get(msg.from);
      if (existing && existing.connectionState !== "failed" && existing.connectionState !== "closed") return;
      if (shouldOffer(me, msg.from)) {
        const pc = getPc(msg.from);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        send({ type: "offer", to: msg.from, sdp: offer });
      } else if (!msg.to) {
        send({ type: "hello", to: msg.from });   // die andere Seite soll anbieten
      }
    } else if (msg.type === "offer") {
      const pc = getPc(msg.from);
      await pc.setRemoteDescription(msg.sdp);
      await flushIce(msg.from);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      send({ type: "answer", to: msg.from, sdp: answer });
    } else if (msg.type === "answer") {
      const pc = pcs.current.get(msg.from);
      if (pc && pc.signalingState === "have-local-offer") {
        await pc.setRemoteDescription(msg.sdp);
        await flushIce(msg.from);
      }
    } else if (msg.type === "ice") {
      const pc = pcs.current.get(msg.from);
      if (pc?.remoteDescription) await pc.addIceCandidate(msg.candidate).catch(() => undefined);
      else pendingIce.current.set(msg.from, [...(pendingIce.current.get(msg.from) ?? []), msg.candidate]);
    } else if (msg.type === "bye") {
      closePeer(msg.from);
    }
  }, [me, getPc, send, flushIce, closePeer]);

  const refresh = useCallback(async () => {
    const r = await getCallState(info.id);
    if (!r.ok) return;
    setInfo(r.data);
    for (const p of r.data.participants) if (p.state !== "verbunden" && p.id !== me) closePeer(p.id);
    if (r.data.ended_at && !ended.current) {
      ended.current = true;
      cleanup();
      setPhase("beendet");
    }
  }, [info.id, me, closePeer, cleanup]);

  const finish = useCallback(async () => {
    if (ended.current) return;
    ended.current = true;
    send({ type: "bye" });
    cleanup();
    setPhase("beendet");
    await leaveCall(info.id);
    void refresh();
  }, [send, cleanup, info.id, refresh]);

  const start = useCallback(async () => {
    if (started.current) return;
    started.current = true;
    setPhase("verbinde");
    if (myState !== "verbunden") {
      const j = await joinCall(info.id);
      if (!j.ok) { setError(j.error); setPhase("fehler"); return; }
    }
    // Mikrofon (und Kamera) – fällt die Kamera aus, geht es nur mit Ton weiter.
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: info.video ? { facingMode: "user" } : false });
    } catch {
      if (info.video) {
        try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); setCamOn(false); } catch { stream = null; }
      }
    }
    if (!stream) {
      setError("Kein Zugriff auf das Mikrofon. Bitte erlaube Mikrofon (und Kamera) für diese Seite in den Browser-Einstellungen.");
      await leaveCall(info.id);
      setPhase("fehler");
      return;
    }
    local.current = stream;
    setLocalStream(stream);

    const sb = browserClient(supabaseUrl, supabaseKey);
    const { data } = await sb.auth.getSession();
    if (data.session) await sb.realtime.setAuth(data.session.access_token);
    const ch = sb.channel(`call:${info.id}`, { config: { private: true, broadcast: { self: false } } });
    ch.on("broadcast", { event: "signal" }, ({ payload }) => { void handle(payload as Signal); })
      .on("postgres_changes", { event: "*", schema: "public", table: "call_participants", filter: `call_id=eq.${info.id}` }, () => { void refresh(); })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") { send({ type: "hello" }); setPhase("aktiv"); void refresh(); }
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") setError("Die Verbindung zum Vermittlungsdienst ist gestört. Bitte prüfe dein Internet.");
      });
    channel.current = ch;
  }, [myState, info.id, info.video, supabaseUrl, supabaseKey, handle, refresh, send]);

  // Automatisch starten (eigener Anruf oder „Annehmen“ aus der Benachrichtigung)
  useEffect(() => {
    if (phase === "verbinde" && !started.current) void start();
  }, [phase, start]);

  // Beim Schließen der Seite auflegen (sendBeacon/keepalive, damit es auch beim Wegwischen ankommt)
  useEffect(() => {
    const onHide = () => {
      if (ended.current || !started.current) return;
      send({ type: "bye" });
      void fetch(`/anruf/${info.id}/verlassen`, { method: "POST", keepalive: true });
    };
    window.addEventListener("pagehide", onHide);
    return () => { window.removeEventListener("pagehide", onHide); };
  }, [info.id, send]);

  useEffect(() => () => { if (!ended.current && started.current) { send({ type: "bye" }); void leaveCall(info.id); } cleanup(); }, [cleanup, info.id, send]);

  // Zustand regelmäßig abgleichen (falls Live-Meldungen ausbleiben)
  useEffect(() => {
    if (phase !== "aktiv" && phase !== "eingehend") return;
    const t = setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 3000);
    return () => clearInterval(t);
  }, [phase, refresh]);

  // Uhr für Dauer und Klingel-Zeitlimit
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const othersConnected = info.participants.filter((p) => p.id !== me && p.state === "verbunden").length;
  const ringing = info.participants.some((p) => p.state === "klingelt");
  useEffect(() => {
    if (phase !== "aktiv" || info.started_by !== me || info.answered_at) return;
    if (now - Date.parse(info.started_at) > RING_SECONDS * 1000) void finish();
  }, [now, phase, info, me, finish]);

  async function accept() { await start(); }
  async function decline() {
    ended.current = true;
    await declineCall(info.id);
    setPhase("beendet");
    void refresh();
  }

  function toggleMute() {
    const next = !muted;
    local.current?.getAudioTracks().forEach((t) => { t.enabled = !next; });
    setMuted(next);
  }
  function toggleCam() {
    const next = !camOn;
    local.current?.getVideoTracks().forEach((t) => { t.enabled = next; });
    setCamOn(next);
  }
  async function switchCam() {
    const nextFacing = facing === "user" ? "environment" : "user";
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: nextFacing } });
      const track = s.getVideoTracks()[0];
      for (const pc of pcs.current.values()) {
        const sender = pc.getSenders().find((x) => x.track?.kind === "video");
        await sender?.replaceTrack(track);
      }
      local.current?.getVideoTracks().forEach((t) => { t.stop(); local.current?.removeTrack(t); });
      local.current?.addTrack(track);
      setLocalStream(local.current ? new MediaStream(local.current.getTracks()) : null);
      setFacing(nextFacing);
    } catch {
      setError("Die andere Kamera lässt sich nicht öffnen.");
    }
  }

  const others = info.participants.filter((p) => p.id !== me);
  const failed = Object.values(conn).some((s) => s === "failed");
  const duration = info.answered_at && !info.ended_at ? formatDuration((now - Date.parse(info.answered_at)) / 1000) : null;
  const title = info.title ?? (others.length === 1 ? others[0].name : "Gruppenanruf");

  return (
    <section className="call" aria-label={info.video ? "Videoanruf" : "Anruf"}>
      <header className="call__head">
        <p className="eyebrow" style={{ margin: 0 }}>{info.video ? "Videoanruf" : "Anruf"}{others.length > 1 ? " · Gruppe" : ""}</p>
        <h1 className="page-title" style={{ margin: 0 }}>{title}</h1>
        <p className="muted" style={{ margin: 0 }} aria-live="polite">
          {phase === "eingehend" && `${info.caller} ruft an …`}
          {phase === "verbinde" && "Verbinde …"}
          {phase === "aktiv" && (duration ?? (ringing ? "Klingelt …" : othersConnected ? "Verbinde …" : "Warte auf andere …"))}
          {phase === "beendet" && "Anruf beendet"}
          {phase === "fehler" && "Anruf nicht möglich"}
        </p>
      </header>

      {error && <p role="alert" className="notice notice--error" style={{ margin: 0 }}>{error}</p>}
      {failed && (
        <p role="alert" className="notice notice--warn" style={{ margin: 0 }}>
          Zu mindestens einer Person kommt keine direkte Verbindung zustande. Das liegt meist am Netz (z. B. Schul-WLAN mit Firewall).
          Versucht es über mobile Daten oder ein anderes WLAN.
        </p>
      )}

      {phase === "eingehend" && (
        <div className="call__incoming">
          <button type="button" className="btn btn--primary call__btn" onClick={accept}>Annehmen</button>
          <button type="button" className="btn btn--danger call__btn" onClick={decline}>Ablehnen</button>
        </div>
      )}

      {(phase === "aktiv" || phase === "verbinde") && (
        <>
          <div className={`call__grid call__grid--${Math.min(others.length, 4)}`}>
            {others.map((p) => (
              <RemoteTile key={p.id} name={p.name} state={p.state} stream={remotes[p.id]} conn={conn[p.id]} video={info.video} />
            ))}
          </div>
          {info.video && localStream && (
            <LocalPreview stream={localStream} hidden={!camOn} mirrored={facing === "user"} />
          )}
          <div className="call__controls" role="group" aria-label="Anrufsteuerung">
            <button type="button" className={`btn call__btn${muted ? " is-on" : ""}`} aria-pressed={muted} onClick={toggleMute}>
              {muted ? "Ton an" : "Stumm"}
            </button>
            {info.video && (
              <>
                <button type="button" className={`btn call__btn${!camOn ? " is-on" : ""}`} aria-pressed={!camOn} onClick={toggleCam}>
                  {camOn ? "Kamera aus" : "Kamera an"}
                </button>
                <button type="button" className="btn call__btn" onClick={switchCam} disabled={!camOn}>Kamera wechseln</button>
              </>
            )}
            <button type="button" className="btn btn--danger call__btn" onClick={() => void finish()}>Auflegen</button>
          </div>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>Lautstärke und Lautsprecher stellst du mit den Tasten deines Handys ein.</p>
        </>
      )}

      {(phase === "beendet" || phase === "fehler") && (
        <div className="call__incoming">
          {info.conversation_id && <Link className="btn" href={`/chat/${info.conversation_id}`}>Zurück zum Chat</Link>}
          <Link className="btn btn--primary" href="/anrufe">Anrufverlauf</Link>
        </div>
      )}

      <ul className="call__people" aria-label="Teilnehmende">
        {info.participants.map((p) => (
          <li key={p.id}><span>{p.name}{p.id === me ? " (du)" : ""}</span><span className="muted">{PARTICIPANT_STATE_LABEL[p.state]}</span></li>
        ))}
      </ul>
    </section>
  );
}

function RemoteTile({ name, state, stream, conn, video }: { name: string; state: string; stream?: MediaStream; conn?: RTCPeerConnectionState; video: boolean }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    if (video && ref.current) ref.current.srcObject = stream ?? null;
    if (!video && audioRef.current) audioRef.current.srcObject = stream ?? null;
  }, [stream, video]);
  const label = conn === "connected" ? "verbunden" : conn === "failed" ? "keine Verbindung" : state === "verbunden" ? "verbinde …" : PARTICIPANT_STATE_LABEL[state as keyof typeof PARTICIPANT_STATE_LABEL];
  return (
    <figure className="call__tile">
      {video ? <video ref={ref} autoPlay playsInline aria-label={`Video von ${name}`} /> : (
        <>
          <div className="call__avatar" aria-hidden="true">{name.slice(0, 1)}</div>
          <audio ref={audioRef} autoPlay />
        </>
      )}
      <figcaption><strong>{name}</strong> <span className="muted">· {label}</span></figcaption>
    </figure>
  );
}

function LocalPreview({ stream, hidden, mirrored }: { stream: MediaStream; hidden: boolean; mirrored: boolean }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => { if (ref.current) ref.current.srcObject = stream; }, [stream]);
  return (
    <video ref={ref} className={`call__self${mirrored ? " is-mirrored" : ""}`} autoPlay playsInline muted
      style={{ visibility: hidden ? "hidden" : "visible" }} aria-label="Dein Kamerabild" />
  );
}
