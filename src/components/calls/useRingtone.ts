"use client";

import { useEffect } from "react";

/** Einfacher Klingelton (zwei kurze Töne alle 2 s) und Vibration, solange `active` wahr ist. */
export function useRingtone(active: boolean) {
  useEffect(() => {
    if (!active) return;
    let ctx: AudioContext | null = null;
    try { ctx = new AudioContext(); } catch { ctx = null; }
    const beep = () => {
      navigator.vibrate?.([400, 200, 400]);
      if (!ctx) return;
      for (const offset of [0, 0.35]) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = 880;
        gain.gain.setValueAtTime(0.0001, ctx.currentTime + offset);
        gain.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + offset + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + offset + 0.25);
        osc.connect(gain).connect(ctx.destination);
        osc.start(ctx.currentTime + offset);
        osc.stop(ctx.currentTime + offset + 0.3);
      }
    };
    beep();
    const t = setInterval(beep, 2000);
    return () => { clearInterval(t); void ctx?.close(); navigator.vibrate?.(0); };
  }, [active]);
}
