import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { generate } from "@/lib/ai/gemini";
import { classifyAiError } from "@/lib/ai/types";
import { systemPrompt, toolsFor, TOOLS } from "@/lib/ai/tools";
import type { CurrentUser } from "@/lib/auth";

function user(perms: string[], isOwner = false): CurrentUser {
  return {
    id: "u1", email: "m@test", isOwner, permissions: new Set(perms),
    role: { id: "r", key: "mitglied", name: "Mitglied", description: "", is_system: true, sort: 4 },
    profile: { first_name: "Mia" } as CurrentUser["profile"],
  };
}

const fakeFetch = (status: number, body: unknown) =>
  (async (_url: unknown, init?: RequestInit) => {
    fakeFetch.last = { url: String(_url), init };
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  }) as unknown as typeof fetch;
fakeFetch.last = null as null | { url: string; init?: RequestInit };

describe("Gemini-Anbindung", () => {
  beforeEach(() => { process.env.GEMINI_API_KEY = "test-schluessel"; });
  afterEach(() => { delete process.env.GEMINI_API_KEY; });

  it("sendet Modell, Schlüssel-Header, Systemanweisung und Werkzeuge", async () => {
    const r = await generate({
      model: "gemini-flash-latest", system: "Sei hilfreich", contents: [{ role: "user", parts: [{ text: "Hallo" }] }],
      tools: [TOOLS[0].decl],
      fetchImpl: fakeFetch(200, { candidates: [{ content: { role: "model", parts: [{ text: "Hi!" }] } }], usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 3 } }),
    });
    expect(r).toMatchObject({ ok: true, inputTokens: 12, outputTokens: 3 });
    expect(fakeFetch.last?.url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent");
    expect((fakeFetch.last?.init?.headers as Record<string, string>)["x-goog-api-key"]).toBe("test-schluessel");
    const body = JSON.parse(String(fakeFetch.last?.init?.body));
    expect(body.systemInstruction.parts[0].text).toBe("Sei hilfreich");
    expect(body.tools[0].functionDeclarations[0].name).toBe("inventar_suchen");
  });

  it("behält Funktionsaufrufe inkl. Signatur unverändert", async () => {
    const part = { functionCall: { name: "inventar_uebersicht", args: {}, id: "c1" }, thoughtSignature: "abc" };
    const r = await generate({ model: "gemini-flash-latest", system: "", contents: [], tools: [], fetchImpl: fakeFetch(200, { candidates: [{ content: { role: "model", parts: [part] } }] }) });
    expect(r.ok && r.content.parts[0]).toEqual(part);
  });

  it("erkennt erschöpftes Kontingent (429 RESOURCE_EXHAUSTED)", async () => {
    const r = await generate({ model: "gemini-flash-latest", system: "", contents: [], tools: [], fetchImpl: fakeFetch(429, { error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Quota exceeded" } }) });
    expect(r).toMatchObject({ ok: false, quotaExhausted: true, status: 429 });
  });

  it("andere Fehler sperren nicht", async () => {
    const r = await generate({ model: "gemini-flash-latest", system: "", contents: [], tools: [], fetchImpl: fakeFetch(400, { error: { code: 400, status: "INVALID_ARGUMENT", message: "Bad" } }) });
    expect(r).toMatchObject({ ok: false, quotaExhausted: false });
  });

  it("meldet fehlenden Schlüssel verständlich", async () => {
    delete process.env.GEMINI_API_KEY;
    const r = await generate({ model: "gemini-flash-latest", system: "", contents: [], tools: [] });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain("GEMINI_API_KEY");
  });

  it("lehnt ungültige Modellnamen ab", async () => {
    const r = await generate({ model: "../evil", system: "", contents: [], tools: [], fetchImpl: fakeFetch(200, {}) });
    expect(r.ok).toBe(false);
  });
});

describe("Werkzeuge und Rechte", () => {
  it("Mitglied ohne Bearbeitungsrechte bekommt keine ändernden Inventar-/Auftragswerkzeuge", () => {
    const names = toolsFor(user(["inventory.view", "ai.use", "orders.view", "calendar.view"])).map((t) => t.decl.name);
    expect(names).toContain("inventar_suchen");
    expect(names).not.toContain("auftrag_anlegen");
    expect(names).not.toContain("geraet_zustand_aendern");
  });
  it("Besucher ohne Inventarrecht bekommt keine Inventarwerkzeuge", () => {
    const names = toolsFor(user(["calendar.view", "ai.use"])).map((t) => t.decl.name);
    expect(names).not.toContain("inventar_suchen");
    expect(names).toContain("termine_auflisten");
  });
  it("Owner bekommt alle Werkzeuge", () => {
    expect(toolsFor(user([], true))).toHaveLength(TOOLS.length);
  });
  it("Werkzeugnamen sind gültig und eindeutig", () => {
    const names = TOOLS.map((t) => t.decl.name);
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(n).toMatch(/^[a-z_]{3,64}$/);
  });
  it("Systemanweisung enthält Name, deutsche Zeit und das Erfindungsverbot", () => {
    const p = systemPrompt({ name: "AK Info", user: user([]), instructions: "Duze alle.", now: new Date("2027-03-10T13:00:00Z") });
    expect(p).toContain("„AK Info“");
    expect(p).toContain("2027-03-10 14:00");
    expect(p).toContain("Erfinde niemals");
    expect(p).toContain("Duze alle.");
  });
});

describe("Warnungsarten", () => {
  it("ordnet Datenbankmeldungen zu", () => {
    expect(classifyAiError("Dein Tageslimit von 10 KI-Anfragen ist erreicht.")).toBe("limit");
    expect(classifyAiError("AK Info wird gerade von jemand anderem benutzt.")).toBe("busy");
    expect(classifyAiError("Das KI-Kontingent bei Google ist aufgebraucht.")).toBe("quota");
    expect(classifyAiError("AK Info ist derzeit ausgeschaltet.")).toBe("off");
    expect(classifyAiError("Irgendwas")).toBe("other");
  });
});
