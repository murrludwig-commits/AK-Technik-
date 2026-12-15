/**
 * Fernbedienung für das Signalpult (Soundboard aus dem Repository „88“, Version 8.5).
 * Spricht dasselbe Protokoll wie die eingebaute iPad-Fernbedienung des Signalpults:
 *  - Befehle: POST an ntfy.sh, Thema „<kanal>c“, Inhalt { p: JSON, m: HMAC-SHA-256 (base64) }
 *  - Schlüssel: PBKDF2(PIN, Salz „sp8-fernbedienung:<kanal>“, 60 000 Runden, SHA-256) → HMAC
 *  - Zustand (Kacheln, Uhr): das Signalpult sendet ihn an Thema „<kanal>s“
 * Läuft im Browser (Web Crypto). Der Code „kanal-1234“ steht im Signalpult unter „Fernbedienung erlauben“.
 */
import type { SoundCommand } from "@/lib/ai/types";

export const NTFY = "https://ntfy.sh";

export interface SignalpultState {
  v: 1;
  t: number;
  phase: string;
  label: string;
  playing: string;
  tiles: [string, string, string][];
}

export function parseCode(code: string): { chan: string; pin: string } | null {
  const m = /^\s*([a-z0-9]{10,20})\s*[-\s·]\s*(\d{4})\s*$/i.exec(code || "");
  return m ? { chan: m[1].toLowerCase(), pin: m[2] } : null;
}

const keyCache = new Map<string, Promise<CryptoKey>>();
function hmacKey(chan: string, pin: string): Promise<CryptoKey> {
  const k = `${chan}-${pin}`;
  let p = keyCache.get(k);
  if (!p) {
    p = (async () => {
      const enc = new TextEncoder();
      const base = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveKey"]);
      return crypto.subtle.deriveKey(
        { name: "PBKDF2", salt: enc.encode(`sp8-fernbedienung:${chan}`), iterations: 60000, hash: "SHA-256" },
        base, { name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign", "verify"],
      );
    })();
    keyCache.set(k, p);
  }
  return p;
}

function b64(u: Uint8Array): string {
  let s = "";
  for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
  return btoa(s);
}

function rnd(n: number): string {
  const a = "abcdefghijkmnpqrstuvwxyz23456789";
  const r = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(r, (x) => a[x % a.length]).join("");
}

/** Befehl unterschreiben – genau wie rcSign() im Signalpult. */
export async function signCommand(chan: string, pin: string, cmd: string, arg = "", d = 0, now = Date.now(), id = rnd(8)): Promise<string> {
  const p = JSON.stringify({ cmd, arg, d, t: now, id });
  const mac = await crypto.subtle.sign("HMAC", await hmacKey(chan, pin), new TextEncoder().encode(p));
  return JSON.stringify({ p, m: b64(new Uint8Array(mac)) });
}

async function post(topic: string, message: string, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  try {
    const r = await fetchImpl(`${NTFY}/`, { method: "POST", body: JSON.stringify({ topic, message }) });
    return r.ok;
  } catch {
    return false;
  }
}

/** Letzten Zustand des Signalpults holen (ntfy speichert Nachrichten eine Zeit lang). */
export async function fetchState(chan: string, fetchImpl: typeof fetch = fetch): Promise<SignalpultState | null> {
  try {
    const r = await fetchImpl(`${NTFY}/${chan}s/json?poll=1&since=12h`);
    if (!r.ok) return null;
    const lines = (await r.text()).split("\n").filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i--) {
      try {
        const ev = JSON.parse(lines[i]) as { event?: string; message?: string };
        if (ev.event !== "message" || !ev.message) continue;
        const s = JSON.parse(ev.message) as SignalpultState;
        if (s && s.v === 1 && Array.isArray(s.tiles)) return s;
      } catch { /* fremde Nachricht */ }
    }
  } catch { /* offline */ }
  return null;
}

const fold = (s: string) => s.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

/** Kachel zum gesprochenen Namen finden (genau, Wortanfang, enthalten). */
export function findTile(tiles: [string, string, string][], name: string): [string, string, string] | null {
  const q = fold(name);
  if (!q) return null;
  return tiles.find((t) => fold(t[1]) === q)
    ?? tiles.find((t) => fold(t[1]).split(" ").some((w) => w.startsWith(q)))
    ?? tiles.find((t) => fold(t[1]).includes(q) || q.includes(fold(t[1])))
    ?? null;
}

/** Befehl ausführen. Gibt eine verständliche Rückmeldung zurück. */
export async function runSound(code: string, action: SoundCommand, fetchImpl: typeof fetch = fetch): Promise<{ ok: boolean; text: string }> {
  const c = parseCode(code);
  if (!c) return { ok: false, text: "Der eingetragene Signalpult-Code ist ungültig (Form: kanal-1234)." };
  if (!globalThis.crypto?.subtle) return { ok: false, text: "Dieser Browser kann die Befehle nicht verschlüsseln. Bitte einen aktuellen Browser verwenden." };
  let cmd: string = action.cmd, arg = "", d = 0, label = "";
  if (action.cmd === "play") {
    const state = await fetchState(c.chan, fetchImpl);
    if (!state) return { ok: false, text: "Das Signalpult antwortet nicht. Ist es am Laptop geöffnet und ist „Fernbedienung erlauben“ eingeschaltet?" };
    const tile = findTile(state.tiles, action.name);
    if (!tile) return { ok: false, text: `Im Signalpult gibt es keine Kachel „${action.name}“. Vorhanden: ${state.tiles.slice(0, 12).map((t) => t[1]).join(", ")}${state.tiles.length > 12 ? " …" : ""}` };
    arg = tile[0];
    label = tile[1];
  }
  if (action.cmd === "goal") { arg = action.side; d = action.minus ? -1 : 1; }
  const msg = await signCommand(c.chan, c.pin, cmd, arg, d);
  const sent = await post(`${c.chan}c`, msg, fetchImpl);
  if (!sent) return { ok: false, text: "Der Befehl konnte nicht gesendet werden (keine Verbindung zu ntfy.sh)." };
  const texts: Record<string, string> = {
    play: `▶ „${label}“ wird abgespielt.`, stop: "■ Alles gestoppt.", toggle: "⏯ Spielzeit-Uhr gestartet bzw. pausiert.", next: "⏭ Weiter zum nächsten Schritt.",
    goal: action.cmd === "goal" ? `⚽ Tor ${action.side === "a" ? "links" : "rechts"} ${action.minus ? "zurückgenommen" : "gezählt"}.` : "",
  };
  cmd = action.cmd;
  return { ok: true, text: `${texts[cmd]} (an das Signalpult gesendet)` };
}
