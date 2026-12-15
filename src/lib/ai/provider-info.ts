/** Beschreibung der unterstützten KI-Anbieter (ohne Schlüssel – die liegen nur auf dem Server). */

export type ProviderKey = "gemini" | "openai" | "anthropic" | "openrouter";

export interface ProviderInfo {
  key: ProviderKey;
  label: string;
  envVar: string;
  defaultModel: string;
  keyUrl: string;
  note: string;
}

export const PROVIDERS: readonly ProviderInfo[] = [
  {
    key: "gemini", label: "Google Gemini", envVar: "GEMINI_API_KEY", defaultModel: "gemini-flash-latest",
    keyUrl: "https://aistudio.google.com/apikey", note: "Kleines kostenloses Kontingent, danach Abrechnung über Google.",
  },
  {
    key: "anthropic", label: "Anthropic Claude", envVar: "ANTHROPIC_API_KEY", defaultModel: "claude-opus-5-5",
    keyUrl: "https://platform.claude.com/settings/keys", note: "Abrechnung über Guthaben im Anthropic-Konto. Günstigstes Modell: claude-haiku-5-5.",
  },
  {
    key: "openai", label: "OpenAI (ChatGPT)", envVar: "OPENAI_API_KEY", defaultModel: "",
    keyUrl: "https://platform.openai.com/api-keys", note: "Abrechnung über Guthaben im OpenAI-Konto. Modellname aus der Liste wählen.",
  },
  {
    key: "openrouter", label: "OpenRouter (viele KIs)", envVar: "OPENROUTER_API_KEY", defaultModel: "openrouter/auto",
    keyUrl: "https://openrouter.ai/keys", note: "Ein Schlüssel für Modelle vieler Anbieter (z. B. Mistral, DeepSeek, Llama). Einige Modelle sind kostenlos.",
  },
];

export function isProvider(v: string): v is ProviderKey {
  return PROVIDERS.some((p) => p.key === v);
}

export function providerInfo(key: ProviderKey | string): ProviderInfo {
  return PROVIDERS.find((p) => p.key === key) ?? PROVIDERS[0];
}
