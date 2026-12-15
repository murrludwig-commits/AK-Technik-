// @vitest-environment node
import { describe, expect, it } from "vitest";
import { findTile, parseCode, runSound, signCommand } from "@/lib/signalpult";

/* Wörtlich aus signalpult.html (Repository „88“, Version 8.5): Schlüssel und Prüfung der Fernbedienung. */
const rcKeys: Record<string, Promise<CryptoKey>> = {};
function rcKey(chan: string, pin: string) {
  const k = chan + "-" + pin;
  return rcKeys[k] || (rcKeys[k] = (async () => {
    const enc = new TextEncoder(), base = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", salt: enc.encode("sp8-fernbedienung:" + chan), iterations: 60000, hash: "SHA-256" }, base, { name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign", "verify"]);
  })());
}
const unb64 = (s: string) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
const settings = { rcChan: "abcdefghij12", rcPin: "4711" };
async function rcOpen(txt: string) {
  let o; try { o = JSON.parse(txt); } catch { return null; }
  if (!o || typeof o !== "object") return null;
  if (typeof o.p !== "string" || typeof o.m !== "string" || o.p.length > 2000) return null;
  try {
    const ok = await crypto.subtle.verify("HMAC", await rcKey(settings.rcChan, settings.rcPin), unb64(o.m), new TextEncoder().encode(o.p));
    return ok ? JSON.parse(o.p) : null;
  } catch { return null; }
}

describe("Signalpult-Fernbedienung", () => {
  it("liest den Code wie das Signalpult", () => {
    expect(parseCode("abcdefghij12-4711")).toEqual({ chan: "abcdefghij12", pin: "4711" });
    expect(parseCode("ABCDEFGHIJ12 4711")).toEqual({ chan: "abcdefghij12", pin: "4711" });
    expect(parseCode("kurz-1")).toBeNull();
  });

  it("das Signalpult akzeptiert unsere Unterschrift – und lehnt eine falsche PIN ab", async () => {
    const good = await signCommand("abcdefghij12", "4711", "play", "t42");
    expect(await rcOpen(good)).toMatchObject({ cmd: "play", arg: "t42", d: 0 });
    const bad = await signCommand("abcdefghij12", "0000", "stop");
    expect(await rcOpen(bad)).toBeNull();
  });

  it("findet Kacheln nach Namen", () => {
    const tiles: [string, string, string][] = [["g1", "Gong", "#f00"], ["a1", "Applaus laut", "#0f0"], ["j1", "Jingle Pause", "#00f"]];
    expect(findTile(tiles, "gong")?.[0]).toBe("g1");
    expect(findTile(tiles, "applaus")?.[0]).toBe("a1");
    expect(findTile(tiles, "pause")?.[0]).toBe("j1");
    expect(findTile(tiles, "trompete")).toBeNull();
  });

  it("schickt „spiel Gong“ an das richtige Thema", async () => {
    const posts: { url: string; body: string }[] = [];
    const fake = (async (url: string, init?: RequestInit) => {
      if (String(url).includes("/json?poll=1")) {
        const state = { v: 1, t: Date.now(), phase: "idle", label: "", playing: "", tiles: [["g1", "Gong", "#f00"]] };
        return new Response(JSON.stringify({ event: "message", message: JSON.stringify(state) }) + "\n");
      }
      posts.push({ url: String(url), body: String(init?.body) });
      return new Response("{}");
    }) as unknown as typeof fetch;
    const r = await runSound("abcdefghij12-4711", { cmd: "play", name: "gong" }, fake);
    expect(r.ok).toBe(true);
    const sent = JSON.parse(posts[0].body);
    expect(sent.topic).toBe("abcdefghij12c");
    expect(await rcOpen(sent.message)).toMatchObject({ cmd: "play", arg: "g1" });
  });

  it("meldet, wenn das Signalpult nicht antwortet", async () => {
    const fake = (async () => new Response("")) as unknown as typeof fetch;
    const r = await runSound("abcdefghij12-4711", { cmd: "play", name: "gong" }, fake);
    expect(r.ok).toBe(false);
    expect(r.text).toContain("antwortet nicht");
  });
});
