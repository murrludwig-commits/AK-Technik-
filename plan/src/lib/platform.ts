// Laufzeitumgebung: eigenständige Web-App oder Artefakt auf claude.ai.
// Im Artefakt stellt claude.ai Ersatzfunktionen bereit (KI ohne eigenen Schlüssel, Downloads,
// Spracheingabe, Vorlesen). Fehlt eine Funktion, liefert use() null und die App blendet sie aus.

type ClaudeHost = { use: (name: string) => Promise<unknown> };

function host(): ClaudeHost | null {
  const c = (window as unknown as { claude?: ClaudeHost }).claude;
  return c && typeof c.use === "function" ? c : null;
}

/** Läuft die App als Artefakt in claude.ai? */
export function inArtifact(): boolean {
  if (host()) return true;
  try {
    return window.self !== window.top && /claude/.test(document.referrer + location.hostname);
  } catch {
    return true;
  }
}

const cache = new Map<string, Promise<unknown>>();
export function useCapability<T>(name: string): Promise<T | null> {
  const h = host();
  if (!h) return Promise.resolve(null);
  if (!cache.has(name)) cache.set(name, h.use(name).catch(() => null));
  return cache.get(name) as Promise<T | null>;
}

// ---------- Claude über claude.ai (Capability „sample“) ----------

export interface SampleFn {
  (input: string | { role: "user" | "assistant"; content: string }[], opts?: { images?: Blob[]; modelTier?: "quick" | "default" | "complex"; cache?: boolean }): Promise<{ text: string; truncated?: boolean }>;
  limits?: () => Promise<{ images?: boolean }>;
}
export const getSample = () => useCapability<SampleFn>("sample");

// ---------- Downloads ----------

export interface DownloadsApi {
  save: (r: { filename: string; data: Blob | string | ArrayBuffer }) => Promise<{ status: string }>;
}
export const getDownloads = () => useCapability<DownloadsApi>("downloads");

/** Dateiendungen, die claude.ai zum Speichern erlaubt. Andere werden in eine ZIP-Datei verpackt. */
export const ARTIFACT_EXTENSIONS = new Set(
  "gif png jpg jpeg webp mp4 webm mov txt json md docx pptx epub csv ttf html svg pdf xlsx zip fig ics mp3 m4a tif tiff otf woff2 psd ai sketch step stp stl 3mf".split(" "),
);

// ---------- Spracheingabe / Vorlesen ----------

export interface DictationApi {
  start: () => Promise<void>;
  stop: () => Promise<void>;
  onPartial: (cb: (e: { text: string }) => void) => void;
  onFinal: (cb: (e: { text: string }) => void) => void;
  onState: (cb: (e: { state: string; reason?: string }) => void) => void;
}
export const getDictation = () => useCapability<DictationApi>("dictation");

export interface TtsApi {
  speak: (text: string, opts?: { language?: string }) => Promise<void>;
  stop: () => void;
}
export const getTts = () => useCapability<TtsApi>("tts");
