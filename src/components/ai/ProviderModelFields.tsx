"use client";

import { useState } from "react";
import { PROVIDERS, providerInfo, type ProviderKey } from "@/lib/ai/provider-info";

/**
 * Auswahl von KI-Anbieter und Modell. Die Modellliste kommt echt vom Anbieter (wenn ein Schlüssel eingerichtet ist);
 * beim Anbieterwechsel wird das Standardmodell des neuen Anbieters vorgeschlagen.
 */
export function ProviderModelFields({
  provider: initialProvider, model: initialModel, models, keys,
}: {
  provider: ProviderKey; model: string; models: Record<string, string[]>; keys: Record<string, boolean>;
}) {
  const [provider, setProvider] = useState<ProviderKey>(initialProvider);
  const [model, setModel] = useState(initialModel);
  const info = providerInfo(provider);
  const list = models[provider] ?? [];

  return (
    <>
      <div className="form__row">
        <div className="field">
          <label htmlFor="provider">KI-Anbieter</label>
          <select
            id="provider" name="provider" value={provider}
            onChange={(e) => {
              const next = e.target.value as ProviderKey;
              setProvider(next);
              setModel(providerInfo(next).defaultModel);
            }}
          >
            {PROVIDERS.map((p) => (
              <option key={p.key} value={p.key}>{p.label}{keys[p.key] ? "" : " – Schlüssel fehlt"}</option>
            ))}
          </select>
          <span className="field__hint">{info.note}</span>
        </div>
        <div className="field">
          <label htmlFor="model">Modell</label>
          <input id="model" name="model" required list="model-list" value={model} onChange={(e) => setModel(e.target.value)}
            placeholder={info.defaultModel || "Modellname aus der Liste"} maxLength={100} autoComplete="off" />
          <datalist id="model-list">
            {list.map((m) => <option key={m} value={m} />)}
          </datalist>
          <span className="field__hint">
            {keys[provider]
              ? list.length ? `${list.length} Modelle vom Anbieter geladen – tippen zum Filtern.` : "Modellliste konnte nicht geladen werden – Namen von der Anbieterseite eintragen."
              : `Noch kein Schlüssel: auf Vercel die Variable ${info.envVar} anlegen (siehe Anleitung).`}
          </span>
        </div>
      </div>
      {!keys[provider] && (
        <p className="notice notice--error" style={{ margin: 0 }}>
          Für {info.label} ist auf dem Server noch kein Schlüssel eingerichtet. Du kannst trotzdem speichern – AK Info antwortet aber erst, wenn der Schlüssel da ist.
        </p>
      )}
    </>
  );
}
