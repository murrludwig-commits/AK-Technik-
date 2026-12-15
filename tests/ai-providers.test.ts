// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import type { GeminiContent } from "@/lib/ai/gemini";
import { generateWith, stripForGemini, toAnthropicMessages, toOpenAiMessages } from "@/lib/ai/providers";
import { isProvider, providerInfo } from "@/lib/ai/provider-info";
import { TOOLS } from "@/lib/ai/tools";

const calls: { url: string; init?: RequestInit }[] = [];
const fakeFetch = (status: number, body: unknown) =>
  (async (url: unknown, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "request-id": "req_test" } });
  }) as unknown as typeof fetch;
const lastBody = () => JSON.parse(String(calls.at(-1)?.init?.body));

/** Verlauf mit Werkzeugaufruf ohne Kennung (wie Gemini ihn manchmal liefert). */
const history: GeminiContent[] = [
  { role: "user", parts: [{ text: "Welche Mikros sind frei?" }] },
  { role: "model", parts: [{ text: "Ich schaue nach." }, { functionCall: { name: "inventar_suchen", args: { suche: "Mikro" } } }] },
  { role: "user", parts: [{ functionResponse: { name: "inventar_suchen", response: { ergebnis: [] } } }] },
];

afterEach(() => {
  calls.length = 0;
  for (const k of ["OPENAI_API_KEY", "OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY"]) delete process.env[k];
});

describe("Anbieterliste", () => {
  it("kennt die vier Anbieter", () => {
    expect(["gemini", "openai", "anthropic", "openrouter"].every(isProvider)).toBe(true);
    expect(isProvider("unbekannt")).toBe(false);
    expect(providerInfo("anthropic").envVar).toBe("ANTHROPIC_API_KEY");
  });

  it("meldet fehlenden Schlüssel mit Variablennamen", async () => {
    const r = await generateWith({ provider: "openai", model: "gpt-x", system: "", contents: history, tools: [] });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain("OPENAI_API_KEY");
  });

  it("lehnt ungültige Modellnamen ab", async () => {
    process.env.OPENAI_API_KEY = "k";
    const r = await generateWith({ provider: "openai", model: "böse modell; drop", system: "", contents: [], tools: [] });
    expect(!r.ok && r.error).toContain("Modellname");
  });
});

describe("Übersetzung für OpenAI / OpenRouter", () => {
  it("ordnet Werkzeugaufruf und Ergebnis über dieselbe Kennung zu", () => {
    const msgs = toOpenAiMessages("Sys", history);
    expect(msgs[0]).toEqual({ role: "system", content: "Sys" });
    const assistant = msgs.find((m) => m.role === "assistant") as { tool_calls: { id: string }[] };
    const tool = msgs.find((m) => m.role === "tool") as { tool_call_id: string };
    expect(assistant.tool_calls[0].id).toBe(tool.tool_call_id);
  });

  it("beantwortet offene Werkzeugaufrufe, wenn der Verlauf gekürzt wurde", () => {
    const msgs = toOpenAiMessages("Sys", history.slice(0, 2));
    expect(msgs.at(-1)).toMatchObject({ role: "tool", content: "Kein Ergebnis." });
  });

  it("schickt Anfrage an OpenRouter und liest Werkzeugaufrufe zurück", async () => {
    process.env.OPENROUTER_API_KEY = "or-key";
    const r = await generateWith({
      provider: "openrouter", model: "mistralai/mistral-small:free", system: "Sys", contents: [history[0]], tools: [TOOLS[0].decl],
      fetchImpl: fakeFetch(200, { choices: [{ message: { content: null, tool_calls: [{ id: "c9", function: { name: "inventar_suchen", arguments: "{\"suche\":\"Mikro\"}" } }] } }], usage: { prompt_tokens: 20, completion_tokens: 5 } }),
    });
    expect(calls[0].url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe("Bearer or-key");
    expect(lastBody().tools[0].function.name).toBe("inventar_suchen");
    expect(r).toMatchObject({ ok: true, inputTokens: 20, outputTokens: 5 });
    expect(r.ok && r.content.parts[0].functionCall).toEqual({ name: "inventar_suchen", args: { suche: "Mikro" }, id: "c9" });
  });

  it("erkennt aufgebrauchtes Guthaben (OpenAI insufficient_quota, OpenRouter 402)", async () => {
    process.env.OPENAI_API_KEY = "k";
    const a = await generateWith({ provider: "openai", model: "gpt-x", system: "", contents: [history[0]], tools: [], fetchImpl: fakeFetch(429, { error: { message: "You exceeded your current quota", code: "insufficient_quota" } }) });
    expect(a).toMatchObject({ ok: false, quotaExhausted: true });
    process.env.OPENROUTER_API_KEY = "k";
    const b = await generateWith({ provider: "openrouter", model: "x/y", system: "", contents: [history[0]], tools: [], fetchImpl: fakeFetch(402, { error: { message: "Insufficient credits", code: 402 } }) });
    expect(b).toMatchObject({ ok: false, quotaExhausted: true });
    const c = await generateWith({ provider: "openrouter", model: "x/y", system: "", contents: [history[0]], tools: [], fetchImpl: fakeFetch(400, { error: { message: "bad", code: 400 } }) });
    expect(c).toMatchObject({ ok: false, quotaExhausted: false });
  });
});

describe("Übersetzung für Anthropic Claude", () => {
  it("setzt tool_use und tool_result passend zusammen", () => {
    const msgs = toAnthropicMessages(history);
    expect(msgs.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    const use = (msgs[1].content as { type: string; id?: string }[]).find((b) => b.type === "tool_use")!;
    const res = (msgs[2].content as { type: string; tool_use_id?: string }[])[0];
    expect(res).toMatchObject({ type: "tool_result", tool_use_id: use.id });
  });

  it("schickt gespeicherte Claude-Rohdaten (z. B. Denkblöcke) unverändert zurück", () => {
    const raw = { type: "thinking", thinking: "", signature: "sig" };
    const msgs = toAnthropicMessages([history[0], { role: "model", parts: [{ _a: raw }, { text: "Antwort", _a: { type: "text", text: "Antwort" } }] }]);
    expect(msgs[1].content).toEqual([raw, { type: "text", text: "Antwort" }]);
  });

  it("ergänzt fehlende Ergebnisse und beginnt immer mit dem Benutzer", () => {
    const msgs = toAnthropicMessages([history[1], history[0], history[1]]);
    expect(msgs[0].role).toBe("user");
    const last = msgs.at(-1)!;
    expect(last.role).toBe("user");
    expect((last.content as { type: string }[])[0].type).toBe("tool_result");
  });

  it("ruft Claude über das offizielle SDK auf und liest die Antwort", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-ant-test";
    const r = await generateWith({
      provider: "anthropic", model: "claude-haiku-5-5", system: "Sys", contents: history, tools: [TOOLS[0].decl],
      fetchImpl: fakeFetch(200, {
        id: "msg_1", type: "message", role: "assistant", model: "claude-haiku-5-5", stop_reason: "end_turn", stop_sequence: null,
        content: [{ type: "text", text: "Zwei Mikros sind frei." }], usage: { input_tokens: 50, output_tokens: 8 },
      }),
    });
    expect(calls[0].url).toContain("api.anthropic.com/v1/messages");
    const body = lastBody();
    expect(body.model).toBe("claude-haiku-5-5");
    expect(body.system).toBe("Sys");
    expect(body.tools[0].input_schema.type).toBe("object");
    expect(body.output_config).toEqual({ effort: "low" });
    expect(r).toMatchObject({ ok: true, inputTokens: 50, outputTokens: 8 });
    expect(r.ok && r.content.parts[0].text).toBe("Zwei Mikros sind frei.");
  });

  it("nutzt bei Claude Opus 5.5 die Ausweichlösung bei Ablehnungen", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-ant-test";
    await generateWith({
      provider: "anthropic", model: "claude-opus-5-5", system: "", contents: [history[0]], tools: [],
      fetchImpl: fakeFetch(200, { id: "m", type: "message", role: "assistant", model: "claude-opus-5-5", stop_reason: "end_turn", content: [{ type: "text", text: "ok" }], usage: { input_tokens: 1, output_tokens: 1 } }),
    });
    expect(lastBody().fallbacks).toBe("default");
    expect(String((calls[0].init?.headers as Headers | Record<string, string>) instanceof Headers ? (calls[0].init!.headers as Headers).get("anthropic-beta") : (calls[0].init?.headers as Record<string, string>)["anthropic-beta"])).toContain("server-side-fallback");
  });

  it("meldet Ablehnung und leeres Guthaben verständlich", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-ant-test";
    const refused = await generateWith({
      provider: "anthropic", model: "claude-haiku-5-5", system: "", contents: [history[0]], tools: [],
      fetchImpl: fakeFetch(200, { id: "m", type: "message", role: "assistant", model: "claude-haiku-5-5", stop_reason: "refusal", content: [], usage: { input_tokens: 1, output_tokens: 0 } }),
    });
    expect(!refused.ok && refused.error).toContain("abgelehnt");
    const credit = await generateWith({
      provider: "anthropic", model: "claude-haiku-5-5", system: "", contents: [history[0]], tools: [],
      fetchImpl: fakeFetch(400, { type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API." } }),
    });
    expect(credit).toMatchObject({ ok: false, quotaExhausted: true });
  });
});

describe("Gemini bekommt keine fremden Rohdaten", () => {
  it("entfernt Claude-Blöcke vor dem Senden", () => {
    const out = stripForGemini([{ role: "model", parts: [{ _a: { type: "thinking" } }, { text: "Hi", _a: { type: "text" } }] }]);
    expect(out).toEqual([{ role: "model", parts: [{ text: "Hi" }] }]);
  });
});
