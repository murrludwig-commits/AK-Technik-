"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { startCall } from "@/app/anrufe/actions";

/** „Anrufen“ und „Video“ im Kopf eines Chats. */
export function CallButtons({ conversationId }: { conversationId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function call(video: boolean) {
    setBusy(true);
    setError(null);
    const r = await startCall(conversationId, video);
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    router.push(`/anruf/${r.data}`);
  }
  return (
    <>
      <button type="button" className="btn" disabled={busy} onClick={() => call(false)}>Anrufen</button>
      <button type="button" className="btn" disabled={busy} onClick={() => call(true)}>Video</button>
      {error && <p role="alert" className="notice notice--error" style={{ margin: 0, flexBasis: "100%" }}>{error}</p>}
    </>
  );
}
