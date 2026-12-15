"use client";

import { useEffect, useState } from "react";
import { AiError, PROVIDER_NAMES, askDevice, detectProvider, type Access } from "@/lib/ai/device";
import { forgetAccess, isStored, loadAccess, mask, saveAccess } from "@/lib/ai/device/secret";

/**
 * Eigener KI-Schlüssel (Gemini, OpenAI oder Claude). Er bleibt verschlüsselt auf diesem Gerät
 * (AES-GCM, Geräteschlüssel nicht auslesbar) und wird nie an den AK-Server geschickt.
 */
export function DeviceKeyPanel({ onChange }: { onChange?: (a: Access | null) => void }) {
  const [access, setAccess] = useState<Access | null>(null);
  const [stored, setStored] = useState(false);
  const [key, setKey] = useState("");
  const [remember, setRemember] = useState(true);
  const [state, setState] = useState<{ kind: "" | "busy" | "ok" | "error"; text: string }>({ kind: "", text: "" });

  useEffect(() => {
    let alive = true;
    void (async () => {
      const a = await loadAccess();
      const s = await isStored();
      if (!alive) return;
      setAccess(a);
      setStored(s);
    })();
    return () => { alive = false; };
  }, []);

  const provider = detectProvider(key);

  async function saveAndTest() {
    const k = key.trim();
    const p = detectProvider(k);
    if (!p) {
      setState({ kind: "error", text: "Diesen Schlüssel erkenne ich nicht. Gemini-Schlüssel beginnen mit „AQ.“ oder „AIza“, OpenAI mit „sk-“, Claude mit „sk-ant-“." });
      return;
    }
    setState({ kind: "busy", text: "Verbindung wird getestet …" });
    let model: string | undefined;
    try {
      await askDevice({ provider: p, key: k }, "Antworte nur mit dem Wort OK.", [{ role: "user", text: "Test" }], undefined, (m) => { model = m; });
      const a: Access = { provider: p, key: k, model };
      await saveAccess(a, remember);
      setAccess(a);
      setStored(remember);
      setKey("");
      onChange?.(a);
      setState({ kind: "ok", text: `✓ Verbindung klappt (${PROVIDER_NAMES[p]}${model ? `, Modell ${model}` : ""}).` });
    } catch (e) {
      setState({ kind: "error", text: e instanceof AiError ? e.message : "Test fehlgeschlagen. Bist du online?" });
    }
  }

  async function forget() {
    await forgetAccess();
    setAccess(null);
    setStored(false);
    onChange?.(null);
    setState({ kind: "ok", text: "Schlüssel gelöscht. AK Info nutzt jetzt die festen Befehle." });
  }

  return (
    <div className="ai-keypanel">
      {access ? (
        <p style={{ margin: 0, fontSize: 14 }}>
          <strong>{PROVIDER_NAMES[access.provider]}</strong> · Schlüssel {mask(access.key)}{access.model ? ` · Modell ${access.model}` : ""}
          <br /><span className="muted">{stored ? "Verschlüsselt auf diesem Gerät gespeichert." : "Nur für diese Sitzung – wird beim Schließen vergessen."}</span>
        </p>
      ) : (
        <p style={{ margin: 0, fontSize: 14 }}>
          Noch kein eigener KI-Schlüssel auf diesem Gerät – AK Info antwortet mit den festen Befehlen.
          Mit Schlüssel beantwortet die KI auch freie Fragen.
        </p>
      )}
      <div className="field" style={{ marginTop: 8 }}>
        <label htmlFor="ai-key">{access ? "Anderen Schlüssel eintragen" : "API-Schlüssel"}</label>
        <input id="ai-key" type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} placeholder="AQ.… / AIza… / sk-… / sk-ant-…" />
        <span className="field__hint">{key ? (provider ? `Erkannt: ${PROVIDER_NAMES[provider]}` : "Anbieter nicht erkannt") : "Der Anbieter wird am Schlüssel erkannt."}</span>
      </div>
      <label className="check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Auf diesem Gerät merken (sonst nur diese Sitzung)</label>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
        <button type="button" className="btn btn--primary" onClick={saveAndTest} disabled={!key.trim() || state.kind === "busy"}>{state.kind === "busy" ? "Teste …" : "Speichern & testen"}</button>
        {access && <button type="button" className="btn" onClick={forget}>Schlüssel löschen</button>}
      </div>
      {state.text && <p role={state.kind === "error" ? "alert" : "status"} className={`notice ${state.kind === "error" ? "notice--error" : state.kind === "ok" ? "notice--ok" : "notice--info"}`} style={{ marginTop: 8 }}>{state.text}</p>}
      <details style={{ marginTop: 8, fontSize: 13 }}>
        <summary>Wo bekomme ich einen Schlüssel?</summary>
        <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
          <li>Google Gemini: aistudio.google.com → „Get API key“ (kostenlos, beginnt mit „AQ.“)</li>
          <li>OpenAI (ChatGPT): platform.openai.com → „API keys“ (beginnt mit „sk-“)</li>
          <li>Claude (Anthropic): console.anthropic.com → „API Keys“ (beginnt mit „sk-ant-“)</li>
        </ul>
        <p style={{ margin: "6px 0 0" }} className="muted">
          Der Schlüssel steht nirgends im Code und geht nie an den AK-Server – nur direkt an den Anbieter. Jede Person trägt ihren eigenen ein.
          App-Daten (Termine, Aufträge …) bekommt die KI nur, soweit du sie sehen darfst.
        </p>
      </details>
    </div>
  );
}
