import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { ArrowDown, ArrowUp, Bot, Check, Fingerprint, KeyRound, Plus, Settings as SettingsIcon, Trash2, X } from "lucide-react";
import { uid } from "../../lib/db";
import {
  AI_TASK_LABEL,
  DEFAULT_SHORTCUTS,
  SHORTCUT_LABEL,
  WIDGET_LABEL,
  useSettings,
  type AITask,
  type ProviderConfig,
} from "../../lib/settings";
import { NOTIFICATION_LABEL, type CustomFieldDef, type NotificationType } from "../../lib/types";
import { deleteSecret, hasSecret, saveSecret } from "../../lib/crypto";
import { biometricAvailable, registerBiometric, setPin } from "../../lib/lock";
import { browserNotificationsSupported, requestBrowserPermission } from "../../lib/notify";
import { callProvider } from "../../lib/ai/providers";
import { comboFromEvent, prettyCombo } from "../../lib/shortcuts";
import { toast, toastError } from "../../lib/toast";
import { Field, Notice, PageHeader, Segmented, Spinner, Toggle, cx, useConfirm } from "../../components/ui";
import { CategoryManager } from "../events/shared";
import { UNIT_LABEL } from "../../lib/floorplan";
import { inArtifact } from "../../lib/platform";

function Card({ id, title, children, hint }: { id: string; title: string; children: React.ReactNode; hint?: string }) {
  return (
    <section id={id} className="card scroll-mt-20 p-5">
      <h2 className="text-lg font-semibold">{title}</h2>
      {hint && <p className="mb-3 text-sm text-slate-500">{hint}</p>}
      <div className={hint ? "" : "mt-3"}>{children}</div>
    </section>
  );
}

export default function SettingsPage() {
  const { settings: s, update } = useSettings();
  const location = useLocation();
  const [catOpen, setCatOpen] = useState(false);

  useEffect(() => {
    const id = location.hash.replace("#", "");
    if (id) setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth" }), 100);
  }, [location.hash]);

  const nav = [
    ["darstellung", "Darstellung"],
    ["module", "Module"],
    ["dashboard", "Dashboard"],
    ["felder", "Eigene Felder"],
    ["benachrichtigungen", "Benachrichtigungen"],
    ["sicherheit", "Sicherheit"],
    ["ki", "KI-Anbieter"],
    ["backup", "Backup"],
    ["tastenkuerzel", "Tastenkürzel"],
    ["app", "App & Installation"],
  ];

  return (
    <div className="animate-fade-in">
      <PageHeader title="Einstellungen" subtitle="Alles wird lokal auf diesem Gerät gespeichert" icon={<SettingsIcon size={22} />} />
      <div className="grid gap-6 lg:grid-cols-[200px_1fr]">
        <nav className="hidden h-fit space-y-0.5 lg:sticky lg:top-4 lg:block">
          {nav.map(([id, label]) => (
            <a key={id} href={`#/einstellungen#${id}`} onClick={(e) => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: "smooth" }); }} className="block rounded-lg px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5">
              {label}
            </a>
          ))}
        </nav>
        <div className="space-y-5">
          <Card id="darstellung" title="Darstellung & Sprache">
            <div className="flex flex-wrap items-center gap-6">
              <Field label="Design">
                <Segmented value={s.theme} onChange={(theme) => update({ theme })} options={[{ value: "auto", label: "Automatisch" }, { value: "light", label: "Hell" }, { value: "dark", label: "Dunkel" }]} />
              </Field>
              <Field label="Sprache">
                <select className="input w-auto" value="de" disabled><option value="de">Deutsch</option></select>
              </Field>
              <Field label="Standard-Maßeinheit (Grundrisse)">
                <select className="input w-auto" value={s.unit} onChange={(e) => update({ unit: e.target.value as typeof s.unit })}>
                  {Object.entries(UNIT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </Field>
              <Field label="Standardansicht Veranstaltungen">
                <select className="input w-auto" value={s.eventView} onChange={(e) => update({ eventView: e.target.value as typeof s.eventView })}>
                  <option value="list">Liste</option>
                  <option value="calendar">Kalender</option>
                  <option value="tiles">Kacheln</option>
                  <option value="map">Karte</option>
                </select>
              </Field>
            </div>
            <p className="mt-3 text-xs text-slate-500">Weitere Sprachen sind vorbereitet, aktuell ist die App ausschließlich auf Deutsch.</p>
          </Card>

          <Card id="module" title="Module ein- und ausschalten" hint="Ausgeschaltete Bereiche verschwinden aus Navigation und Dashboard. Daten bleiben erhalten.">
            {(
              [
                ["events", "Veranstaltungsverwaltung"],
                ["poster", "Plakatdesigner"],
                ["floorplan", "Grundriss- und 3D-Planer"],
                ["files", "Dateiverwaltung"],
                ["ai", "KI-Assistent"],
              ] as [keyof typeof s.modules, string][]
            ).map(([k, label]) => (
              <Toggle key={k} label={label} checked={s.modules[k]} onChange={(v) => update({ modules: { ...s.modules, [k]: v } })} />
            ))}
          </Card>

          <Card id="dashboard" title="Dashboard anpassen" hint="Reihenfolge und Sichtbarkeit der Bereiche auf der Startseite.">
            <div className="space-y-1">
              {s.dashboard.map((w, i) => (
                <div key={w.widget} className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-1.5 dark:border-white/10">
                  <input type="checkbox" className="accent-brand-600" checked={w.visible} onChange={(e) => update({ dashboard: s.dashboard.map((x) => (x.widget === w.widget ? { ...x, visible: e.target.checked } : x)) })} />
                  <span className="flex-1 text-sm">{WIDGET_LABEL[w.widget]}</span>
                  <button className="icon-btn size-8" disabled={i === 0} onClick={() => { const d = [...s.dashboard]; [d[i - 1], d[i]] = [d[i], d[i - 1]]; void update({ dashboard: d }); }}><ArrowUp size={15} /></button>
                  <button className="icon-btn size-8" disabled={i === s.dashboard.length - 1} onClick={() => { const d = [...s.dashboard]; [d[i + 1], d[i]] = [d[i], d[i + 1]]; void update({ dashboard: d }); }}><ArrowDown size={15} /></button>
                </div>
              ))}
            </div>
          </Card>

          <Card id="felder" title="Eigene Felder & Kategorien" hint="Zusatzfelder erscheinen in jeder Veranstaltung und sind durchsuchbar.">
            <CustomFieldsEditor fields={s.eventCustomFields} onChange={(eventCustomFields) => update({ eventCustomFields })} />
            <div className="mt-4 flex flex-wrap gap-2">
              <button className="btn-secondary" onClick={() => setCatOpen(true)}>Veranstaltungskategorien verwalten</button>
            </div>
            {s.libraryCategories.length > 0 && (
              <div className="mt-4">
                <div className="label">Eigene Kategorien der Objektbibliothek</div>
                <div className="flex flex-wrap gap-2">
                  {s.libraryCategories.map((c) => (
                    <span key={c} className="chip">{c}<button onClick={() => update({ libraryCategories: s.libraryCategories.filter((x) => x !== c) })}><X size={12} /></button></span>
                  ))}
                </div>
              </div>
            )}
          </Card>

          <Card id="benachrichtigungen" title="Benachrichtigungen" hint="Für jede Art einzeln festlegen, wo sie erscheinen soll.">
            <NotificationSettings />
          </Card>

          <Card id="sicherheit" title="Sicherheit">
            <SecuritySettings />
          </Card>

          <Card id="ki" title="KI-Anbieter" hint="Mehrere Anbieter gleichzeitig nutzbar. Schlüssel werden verschlüsselt nur auf diesem Gerät gespeichert und nie in Dateien oder Backups abgelegt.">
            <AISettings />
          </Card>

          <Card id="backup" title="Backup">
            <BackupSettings />
          </Card>

          <Card id="tastenkuerzel" title="Tastenkürzel" hint="Auf ein Kürzel tippen und die neue Tastenkombination drücken.">
            <ShortcutEditor />
          </Card>

          <Card id="app" title="App & Installation">
            <div className="space-y-2 text-sm text-slate-600 dark:text-slate-300">
              <p><strong>iPad:</strong> In Safari auf „Teilen“ → „Zum Home-Bildschirm“. Danach startet AK Technik Plan im Vollbild, funktioniert offline und kann Benachrichtigungen erhalten (ab iPadOS 16.4).</p>
              <p><strong>Windows-PC:</strong> In Edge oder Chrome in der Adressleiste auf „App installieren“ klicken. Die App erscheint im Startmenü und läuft in einem eigenen Fenster.</p>
              <p><strong>Datenhaltung:</strong> Alle Daten liegen ausschließlich in diesem Browser auf diesem Gerät (IndexedDB). Es gibt keine Cloud-Synchronisierung. Für Gerätewechsel: Backup &amp; Datentransfer.</p>
              <p className="text-xs text-slate-500">Version 0.1.0 · Grundversion</p>
            </div>
          </Card>
        </div>
      </div>
      <CategoryManager open={catOpen} onClose={() => setCatOpen(false)} scope="event" />
    </div>
  );
}

function CustomFieldsEditor({ fields, onChange }: { fields: CustomFieldDef[]; onChange: (f: CustomFieldDef[]) => void }) {
  const [label, setLabel] = useState("");
  const [type, setType] = useState<CustomFieldDef["type"]>("text");
  const [opts, setOpts] = useState("");
  return (
    <div className="space-y-2">
      {fields.map((f) => (
        <div key={f.id} className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-white/10">
          <span className="flex-1 font-medium">{f.label}</span>
          <span className="chip">{{ text: "Text", number: "Zahl", date: "Datum", checkbox: "Ja/Nein", select: "Auswahl" }[f.type]}</span>
          {f.options && <span className="text-xs text-slate-500">{f.options.join(", ")}</span>}
          <button className="icon-btn size-8 text-red-600" onClick={() => onChange(fields.filter((x) => x.id !== f.id))}><Trash2 size={14} /></button>
        </div>
      ))}
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Feldname" className="min-w-40 flex-1"><input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="z. B. Budget, Ansprechpartner, Gästezahl" /></Field>
        <Field label="Typ">
          <select className="input" value={type} onChange={(e) => setType(e.target.value as CustomFieldDef["type"])}>
            <option value="text">Text</option>
            <option value="number">Zahl</option>
            <option value="date">Datum</option>
            <option value="checkbox">Ja/Nein</option>
            <option value="select">Auswahl</option>
          </select>
        </Field>
        {type === "select" && <Field label="Optionen (mit Komma)"><input className="input" value={opts} onChange={(e) => setOpts(e.target.value)} /></Field>}
        <button className="btn-primary" disabled={!label.trim()} onClick={() => { onChange([...fields, { id: uid(), label: label.trim(), type, options: type === "select" ? opts.split(",").map((o) => o.trim()).filter(Boolean) : undefined }]); setLabel(""); setOpts(""); }}><Plus size={16} /> Hinzufügen</button>
      </div>
    </div>
  );
}

function NotificationSettings() {
  const { settings: s, update } = useSettings();
  const [perm, setPerm] = useState(browserNotificationsSupported() ? Notification.permission : "unsupported");
  const set = (t: NotificationType, k: "inApp" | "browser" | "email", v: boolean) => update({ notifications: { ...s.notifications, [t]: { ...s.notifications[t], [k]: v } } });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm">Browser-/Systembenachrichtigungen (Windows, iPad):</span>
        {perm === "unsupported" ? (
          <span className="chip">nicht unterstützt{/iPad|iPhone/.test(navigator.userAgent) ? " – App zuerst zum Home-Bildschirm hinzufügen" : ""}</span>
        ) : perm === "granted" ? (
          <span className="chip text-emerald-700"><Check size={12} /> erlaubt</span>
        ) : (
          <button className="btn-secondary min-h-8" onClick={async () => setPerm(await requestBrowserPermission())}>Erlauben</button>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-slate-500 uppercase">
            <tr><th className="py-2">Art</th><th>In-App</th><th>Browser / System</th><th>E-Mail</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-white/5">
            {(Object.keys(NOTIFICATION_LABEL) as NotificationType[]).map((t) => (
              <tr key={t}>
                <td className="py-2">{NOTIFICATION_LABEL[t]}</td>
                {(["inApp", "browser", "email"] as const).map((k) => (
                  <td key={k}><input type="checkbox" className="size-4 accent-brand-600" checked={s.notifications[t][k]} onChange={(e) => set(t, k, e.target.checked)} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Field label="E-Mail-Adresse für E-Mail-Benachrichtigungen" hint="Ohne Server kann die App keine E-Mails selbst versenden. Bei aktivierter E-Mail erscheint in der Benachrichtigungszentrale „Als E-Mail senden“, das einen fertigen Entwurf in deinem E-Mail-Programm öffnet.">
        <input type="email" className="input max-w-sm" value={s.email} onChange={(e) => update({ email: e.target.value })} placeholder="name@beispiel.de" />
      </Field>
      <Notice kind="info">Erinnerungen werden ausgelöst, solange die App geöffnet ist (auch im Hintergrund-Tab). Eine Zustellung bei komplett geschlossener App würde einen Push-Server erfordern und ist bewusst nicht enthalten.</Notice>
    </div>
  );
}

function SecuritySettings() {
  const { settings: s, update } = useSettings();
  const confirm = useConfirm();
  const [bio, setBio] = useState(false);
  useEffect(() => {
    void biometricAvailable().then(setBio);
  }, []);
  return (
    <div className="space-y-3">
      <Toggle
        label="App-Sperre aktivieren"
        hint="Beim Start und nach Inaktivität wird PIN/Passwort bzw. Biometrie verlangt."
        checked={s.security.lockEnabled}
        onChange={async (v) => {
          if (v && !s.security.pinHash) {
            const pin = await confirm({ title: "PIN oder Passwort festlegen", text: "Mindestens 4 Zeichen. Ohne PIN kommst du nur per Biometrie oder gar nicht mehr in die App – gut merken!", input: { label: "PIN/Passwort", type: "password" }, confirmLabel: "Festlegen" });
            if (typeof pin !== "string" || pin.length < 4) return toast("PIN muss mindestens 4 Zeichen haben", "warning");
            await setPin(pin);
            toast("App-Sperre aktiv", "success");
          } else await update({ security: { ...s.security, lockEnabled: v } });
        }}
      />
      {s.security.lockEnabled && (
        <>
          <div className="flex flex-wrap gap-2">
            <button className="btn-secondary" onClick={async () => { const pin = await confirm({ title: "Neue PIN/Passwort", input: { label: "PIN/Passwort", type: "password" }, confirmLabel: "Speichern" }); if (typeof pin === "string" && pin.length >= 4) { await setPin(pin); toast("Geändert", "success"); } }}>
              <KeyRound size={16} /> PIN ändern
            </button>
            {bio ? (
              s.security.biometricCredentialId ? (
                <button className="btn-secondary" onClick={() => update({ security: { ...s.security, biometricCredentialId: undefined } })}><Fingerprint size={16} /> Biometrie entfernen</button>
              ) : (
                <button className="btn-secondary" onClick={async () => { try { await registerBiometric(); toast("Biometrie eingerichtet", "success"); } catch (e) { toastError(e, "Biometrie"); } }}><Fingerprint size={16} /> Face ID / Fingerabdruck / Windows Hello einrichten</button>
              )
            ) : (
              <span className="chip">Biometrie auf diesem Gerät/Browser nicht verfügbar</span>
            )}
          </div>
          <Field label="Automatische Sperre nach Inaktivität">
            <select className="input w-auto" value={s.security.autoLockMinutes} onChange={(e) => update({ security: { ...s.security, autoLockMinutes: +e.target.value } })}>
              <option value={0}>Nie</option>
              {[1, 2, 5, 10, 15, 30, 60].map((m) => <option key={m} value={m}>{m} Minute{m > 1 ? "n" : ""}</option>)}
            </select>
          </Field>
        </>
      )}
      <Notice kind="info">Zugriff nur für dich als Eigentümer und Administrator – es gibt keine weiteren Benutzerkonten. API-Schlüssel werden mit einem nicht auslesbaren Geräteschlüssel (AES-256) verschlüsselt.</Notice>
    </div>
  );
}

function AISettings() {
  const { settings: s, update } = useSettings();
  const confirm = useConfirm();
  const [keys, setKeys] = useState<Record<string, boolean>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [testing, setTesting] = useState<string | null>(null);
  const providers = s.ai.providers;

  useEffect(() => {
    void Promise.all(providers.map(async (p) => [p.id, await hasSecret(p.id)] as const)).then((r) => setKeys(Object.fromEntries(r)));
  }, [providers]);

  const setP = (id: string, patch: Partial<ProviderConfig>) => update({ ai: { ...s.ai, providers: providers.map((p) => (p.id === id ? { ...p, ...patch } : p)) } });

  const test = async (p: ProviderConfig) => {
    setTesting(p.id);
    try {
      const r = await callProvider(p, { system: "Antworte sehr kurz auf Deutsch.", messages: [{ role: "user", content: "Antworte nur mit: Verbindung erfolgreich" }], maxTokens: 300 });
      toast(`${p.label}: ${r.slice(0, 80)}`, "success");
    } catch (e) {
      toastError(e, p.label);
    } finally {
      setTesting(null);
    }
  };

  const addCompatible = async () => {
    const id = "custom-" + uid().slice(0, 8);
    await update({ ai: { ...s.ai, providers: [...providers, { id, kind: "openai-compatible", label: "Lokaler/weiterer Anbieter", model: "llama3.1", baseUrl: "http://localhost:11434/v1", enabled: true }] } });
  };

  return (
    <div className="space-y-4">
      {providers.map((p) => (
        <div key={p.id} className={cx("space-y-3 rounded-xl border p-4", p.enabled ? "border-slate-200 dark:border-white/10" : "border-dashed border-slate-300 opacity-70 dark:border-white/10")}>
          <div className="flex flex-wrap items-center gap-2">
            <Bot size={18} className="text-brand-500" />
            <input className="min-w-0 flex-1 bg-transparent font-medium outline-none" value={p.label} onChange={(e) => setP(p.id, { label: e.target.value })} />
            {keys[p.id] ? <span className="chip text-emerald-700 dark:text-emerald-300"><Check size={12} /> Schlüssel gespeichert</span> : p.kind !== "openai-compatible" && p.kind !== "claude-ai" && <span className="chip">kein Schlüssel</span>}
            <label className="flex items-center gap-1 text-sm"><input type="checkbox" className="accent-brand-600" checked={p.enabled} onChange={(e) => setP(p.id, { enabled: e.target.checked })} /> aktiv</label>
            {p.kind === "openai-compatible" && (
              <button className="icon-btn size-8 text-red-600" onClick={async () => { if (await confirm({ title: "Anbieter entfernen?", confirmLabel: "Entfernen", danger: true })) { await deleteSecret(p.id); await update({ ai: { ...s.ai, providers: providers.filter((x) => x.id !== p.id) } }); } }}><Trash2 size={14} /></button>
            )}
          </div>
          {p.kind === "claude-ai" ? (
            <p className="text-sm text-slate-500">Nutzt dein claude.ai-Konto direkt – kein API-Schlüssel nötig. Funktioniert nur, wenn AK Technik Plan als Artefakt auf claude.ai läuft. Beim ersten Aufruf fragt claude.ai einmal um Erlaubnis.</p>
          ) : (
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Modell" hint={p.kind === "anthropic" ? "Standard: claude-opus-5-5" : p.kind === "gemini" ? "z. B. gemini-2.5-flash, gemini-2.5-pro" : p.kind === "openai" ? "z. B. gpt-4o, gpt-4.1" : "Modellname beim Anbieter"}>
              <input className="input" value={p.model} onChange={(e) => setP(p.id, { model: e.target.value })} />
            </Field>
            {p.kind === "openai-compatible" && (
              <Field label="Adresse (OpenAI-kompatibel)" hint="z. B. Ollama oder LM Studio im lokalen Netz – funktioniert dann auch ohne Internet.">
                <input className="input" value={p.baseUrl ?? ""} onChange={(e) => setP(p.id, { baseUrl: e.target.value })} />
              </Field>
            )}
            <Field label={`API-Schlüssel${p.kind === "openai-compatible" ? " (optional)" : ""}`}>
              <div className="flex gap-2">
                <input type="password" autoComplete="off" className="input" placeholder={keys[p.id] ? "•••••••• (gespeichert)" : "Schlüssel einfügen"} value={drafts[p.id] ?? ""} onChange={(e) => setDrafts({ ...drafts, [p.id]: e.target.value })} />
                <button className="btn-secondary" disabled={!drafts[p.id]} onClick={async () => { await saveSecret(p.id, drafts[p.id].trim()); setDrafts({ ...drafts, [p.id]: "" }); setKeys({ ...keys, [p.id]: true }); toast("Schlüssel verschlüsselt gespeichert", "success"); }}>Speichern</button>
                {keys[p.id] && <button className="icon-btn" title="Schlüssel löschen" onClick={async () => { await deleteSecret(p.id); setKeys({ ...keys, [p.id]: false }); }}><Trash2 size={15} /></button>}
              </div>
            </Field>
          </div>
          )}
          <button className="btn-ghost min-h-8" disabled={!!testing} onClick={() => test(p)}>{testing === p.id ? <Spinner label="Teste…" /> : "Verbindung testen"}</button>
        </div>
      ))}
      {inArtifact() && <Notice kind="info">Hier als Artefakt auf claude.ai sperrt claude.ai Verbindungen zu fremden Servern. Alle KI-Funktionen laufen deshalb über „Claude über claude.ai“. Die anderen Anbieter wirken, wenn die App eigenständig im Browser installiert ist.</Notice>}
      <button className="btn-secondary" onClick={addCompatible}><Plus size={16} /> Weiteren Anbieter hinzufügen (OpenAI-kompatibel, z. B. lokal)</button>

      <div className="border-t border-slate-200 pt-4 dark:border-white/10">
        <div className="label">Welcher Anbieter für welche Aufgabe?</div>
        <div className="grid gap-3 md:grid-cols-2">
          {(Object.keys(AI_TASK_LABEL) as AITask[]).map((t) => (
            <Field key={t} label={AI_TASK_LABEL[t]}>
              <select className="input" value={s.ai.routing[t]} onChange={(e) => update({ ai: { ...s.ai, routing: { ...s.ai.routing, [t]: e.target.value } } })}>
                {providers.map((p) => <option key={p.id} value={p.id}>{p.label} ({p.model})</option>)}
              </select>
            </Field>
          ))}
        </div>
      </div>
      <div className="border-t border-slate-200 pt-4 dark:border-white/10">
        <div className="label">Selbstständigkeit der KI</div>
        <Segmented
          value={s.ai.confirmMode}
          onChange={(confirmMode) => update({ ai: { ...s.ai, confirmMode } })}
          options={[
            { value: "important", label: "Normale Änderungen selbst ausführen" },
            { value: "all", label: "Jede Aktion bestätigen" },
          ]}
        />
        <p className="mt-2 text-xs text-slate-500">Löschen und Archivieren müssen immer bestätigt werden. Alle KI-Änderungen stehen im Verlauf und sind dort rückgängig machbar.</p>
      </div>
      <Notice kind="info">
        Hinweis zur Sicherheit: Die App läuft vollständig auf deinem Gerät und sendet KI-Anfragen direkt an den gewählten Anbieter. Der Schlüssel steht in keiner Quellcode- oder Backupdatei; er liegt verschlüsselt nur in diesem Browser. Nutze nach Möglichkeit einen eigenen Schlüssel mit Ausgabenlimit.
      </Notice>
    </div>
  );
}

function BackupSettings() {
  const { settings: s, update } = useSettings();
  const confirm = useConfirm();
  const [hasPw, setHasPw] = useState(false);
  useEffect(() => {
    void hasSecret("backupPassword").then(setHasPw);
  }, []);
  const b = s.backup;
  const set = (patch: Partial<typeof b>) => update({ backup: { ...b, ...patch } });
  return (
    <div>
      <Toggle label="Tägliche automatische Backups" checked={b.daily} onChange={(daily) => set({ daily })} />
      <Toggle label="Wöchentliche automatische Backups" checked={b.weekly} onChange={(weekly) => set({ weekly })} />
      <Toggle label="Backup vor wichtigen Änderungen" hint="Vor Löschen, Papierkorb leeren und kompletter Wiederherstellung" checked={b.beforeChanges} onChange={(beforeChanges) => set({ beforeChanges })} />
      <Toggle label="Backup beim Schließen/Verlassen" hint="Soweit der Browser es zulässt (nicht garantiert)" checked={b.onClose} onChange={(onClose) => set({ onClose })} />
      <Toggle label="Automatische Backup-Prüfung" hint="Prüfsummen aller Sicherungen regelmäßig kontrollieren" checked={b.verifyAuto} onChange={(verifyAuto) => set({ verifyAuto })} />
      <Toggle
        label="Backups verschlüsseln (Passwortschutz)"
        hint={hasPw ? "Passwort ist gespeichert (verschlüsselt auf diesem Gerät)." : "Für automatische Backups wird das Passwort verschlüsselt auf dem Gerät hinterlegt."}
        checked={b.encrypt}
        onChange={async (encrypt) => {
          if (encrypt) {
            const pw = await confirm({ title: "Backup-Passwort festlegen", text: "Ohne dieses Passwort lassen sich verschlüsselte Sicherungen NICHT wiederherstellen – auch nicht auf einem anderen Gerät. Bitte sicher notieren.", input: { label: "Passwort (mind. 8 Zeichen)", type: "password" }, confirmLabel: "Festlegen" });
            if (typeof pw !== "string" || pw.length < 8) return toast("Passwort zu kurz", "warning");
            await saveSecret("backupPassword", pw);
            setHasPw(true);
          }
          await set({ encrypt });
        }}
      />
      <Field label="Automatische Sicherungen aufbewahren" className="mt-2">
        <select className="input w-auto" value={b.keep} onChange={(e) => set({ keep: +e.target.value })}>
          {[5, 10, 20, 30, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </Field>
      <p className="mt-2 text-xs text-slate-500">Manuelle Sicherungen werden nie automatisch gelöscht. Externer Speicherort: Seite „Backup &amp; Transfer“.</p>
    </div>
  );
}

function ShortcutEditor() {
  const { settings: s, update } = useSettings();
  const [rec, setRec] = useState<string | null>(null);
  useEffect(() => {
    if (!rec) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") return setRec(null);
      const c = comboFromEvent(e);
      if (!c || ["Mod", "Alt", "Shift"].includes(c) || c.endsWith("+")) return;
      void update({ shortcuts: { ...s.shortcuts, [rec]: c } });
      setRec(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [rec, s.shortcuts, update]);
  return (
    <div className="space-y-1">
      {Object.keys(DEFAULT_SHORTCUTS).map((k) => (
        <div key={k} className="flex items-center gap-3 py-1 text-sm">
          <span className="flex-1">{SHORTCUT_LABEL[k]}</span>
          <button className={cx("min-w-28 rounded-lg border px-3 py-1 font-mono text-xs", rec === k ? "border-brand-500 bg-brand-50 dark:bg-brand-500/15" : "border-slate-300 dark:border-white/15")} onClick={() => setRec(k)}>
            {rec === k ? "Taste drücken…" : prettyCombo(s.shortcuts[k])}
          </button>
        </div>
      ))}
      <button className="btn-ghost mt-2" onClick={() => update({ shortcuts: DEFAULT_SHORTCUTS })}>Standard wiederherstellen</button>
      <p className="text-xs text-slate-500">In den Editoren gelten zusätzlich: Strg/⌘+Z Rückgängig, Strg/⌘+Y Wiederholen, Strg/⌘+C/V/D Kopieren/Einfügen/Duplizieren, Strg/⌘+G Gruppieren, Entf Löschen, Pfeiltasten Verschieben, R Drehen (Grundriss).</p>
    </div>
  );
}

