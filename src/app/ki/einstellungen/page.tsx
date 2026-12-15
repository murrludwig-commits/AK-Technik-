import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { Field, SelectField } from "@/components/form/Field";
import { can, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fullName } from "@/lib/types";
import { forceReleaseLock, saveAiSettings, setUserLimit } from "../actions";
import { ProviderModelFields } from "@/components/ai/ProviderModelFields";
import { PROVIDERS, isProvider, providerInfo } from "@/lib/ai/provider-info";
import { hasKey, listModels } from "@/lib/ai/providers";
import { KnowledgeUpload } from "@/components/ai/KnowledgeUpload";
import { requireSupabaseConfig } from "@/lib/env";
import { deleteKnowledge, saveExtras } from "../wissen/actions";

export const metadata: Metadata = { title: "KI-Einstellungen" };

const dtFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" });
const STATUS: Record<string, [string, string]> = {
  vorgeschlagen: ["offen", "chip--info"], ausgefuehrt: ["ausgeführt", "chip--ok"], abgelehnt: ["abgelehnt", "chip--neutral"], fehlgeschlagen: ["fehlgeschlagen", "chip--error"],
};

export default function AiSettingsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AiSettings />
    </Suspense>
  );
}

/** Zeitpunkt vor n Tagen (ISO) – als Funktion, damit er beim Abruf bestimmt wird. */
function daysAgo(n: number): string {
  return new Date(Date.now() - n * 86_400_000).toISOString();
}

async function AiSettings() {
  const user = await requireUser();
  if (!can(user, "ai.manage")) return <NoAccess permission="ai.manage" />;
  const supabase = await createClient();
  const [{ data: s }, { data: lock }, { data: limits }, { data: usage }, { data: actions }, { data: people }] = await Promise.all([
    supabase.from("ai_settings").select("*").maybeSingle(),
    supabase.rpc("ai_status"),
    supabase.from("ai_user_limits").select("user_id, daily_limit"),
    supabase.from("ai_usage").select("user_id, created_at, input_tokens, output_tokens, ok, error").gte("created_at", daysAgo(7)).order("created_at", { ascending: false }).limit(2000),
    supabase.from("ai_actions").select("id, user_id, tool, summary, status, created_at").order("created_at", { ascending: false }).limit(50),
    supabase.from("profiles").select("id, first_name, last_name, email, is_owner, status, role:roles(key, name)").eq("status", "active").order("last_name"),
  ]);
  if (!s) return <p className="notice notice--error">KI-Einstellungen konnten nicht geladen werden.</p>;
  const provider = isProvider(s.provider) ? s.provider : "gemini";
  const { data: docs } = await supabase.from("knowledge_docs").select("id, title, mime, size_bytes, created_at").order("created_at", { ascending: false });
  const { url: sbUrl, publishableKey } = requireSupabaseConfig();
  const keys = Object.fromEntries(PROVIDERS.map((p) => [p.key, hasKey(p.key)]));
  const modelLists = Object.fromEntries(await Promise.all(PROVIDERS.map(async (p) => {
    if (!keys[p.key]) return [p.key, [] as string[]];
    const r = await listModels(p.key);
    return [p.key, r.ok ? r.models : []];
  })));

  type Person = { id: string; first_name: string; last_name: string; email: string | null; is_owner: boolean; role: { key: string; name: string } | null };
  const persons = (people ?? []) as unknown as Person[];
  const name = new Map(persons.map((p) => [p.id, fullName(p)]));
  const limitOf = new Map((limits ?? []).map((l) => [l.user_id, l.daily_limit as number | null]));
  const today = new Date().toISOString().slice(0, 10);
  const rows = usage ?? [];
  const todayRows = rows.filter((r) => r.created_at.slice(0, 10) === today);
  const tokens = rows.reduce((t, r) => t + (r.input_tokens ?? 0) + (r.output_tokens ?? 0), 0);
  const errors = rows.filter((r) => r.ok === false);
  const perUser = new Map<string, number>();
  for (const r of todayRows) if (r.user_id) perUser.set(r.user_id, (perUser.get(r.user_id) ?? 0) + 1);
  const st = lock as { busy?: boolean; quota_blocked?: boolean; quota_until?: string; quota_message?: string } | null;
  const effective = (p: Person) =>
    p.is_owner || p.role?.key === "admin" ? "unbegrenzt (Rolle)" : limitOf.has(p.id) ? (limitOf.get(p.id) === null ? "unbegrenzt (individuell)" : `${limitOf.get(p.id)} (individuell)`) : `${s.daily_limit} (Standard)`;

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/ki">{s.assistant_name}</Link></p>
          <h1 className="page-title">KI-Einstellungen</h1>
        </div>
      </header>

      {st?.quota_blocked && (
        <p className="notice notice--error">
          Kontingent bei {providerInfo(provider).label} erschöpft – gesperrt bis {st.quota_until ? dtFmt.format(new Date(st.quota_until)) : "?"}. {st.quota_message}
        </p>
      )}
      {!keys[provider] && (
        <p className="notice notice--error">Für den gewählten Anbieter {providerInfo(provider).label} ist auf dem Server kein Schlüssel eingerichtet (Umgebungsvariable <code>{providerInfo(provider).envVar}</code>). Ohne ihn kann {s.assistant_name} nicht antworten.</p>
      )}

      <section className="kpis" aria-label="Nutzung">
        <div className="kpi"><span className="kpi__label">Anfragen heute</span><span className="kpi__value">{todayRows.length}</span></div>
        <div className="kpi"><span className="kpi__label">Anfragen 7 Tage</span><span className="kpi__value">{rows.length}</span></div>
        <div className="kpi"><span className="kpi__label">Tokens 7 Tage</span><span className="kpi__value">{tokens.toLocaleString("de-DE")}</span></div>
        <div className={`kpi${errors.length ? " kpi--warn" : ""}`}><span className="kpi__label">Fehler 7 Tage</span><span className="kpi__value">{errors.length}</span></div>
      </section>
      <p className="muted" style={{ margin: 0, fontSize: 12 }}>Die genauen Kosten zeigt der Anbieter in deinem Konto. Hier stehen die verbrauchten Tokens als Anhaltspunkt.</p>

      <section className="card" aria-labelledby="h-mode" style={{ borderColor: "var(--accent)" }}>
        <h2 id="h-mode" className="card__title">Betriebsart</h2>
        <ActionForm action={saveExtras} submitLabel="Betriebsart speichern">
          <label className="check"><input type="radio" name="mode" value="geraet" defaultChecked={s.mode === "geraet" || !s.mode} /> <span><strong>Eigener KI-Schlüssel auf dem Gerät (empfohlen).</strong> Jede Person trägt im Chat unter „Schlüssel“ ihren eigenen Gemini-, OpenAI- oder Claude-Schlüssel ein; er bleibt verschlüsselt auf ihrem Gerät. Die KI kennt Termine, Aufträge, Aufgaben und Anleitungen (nur was die Person sehen darf) und löst App-Aktionen über die festen Befehle aus. Ohne Schlüssel oder wenn die KI nicht antwortet, übernehmen automatisch die festen Befehle. Keine Kosten für den AK.</span></label>
          <label className="check"><input type="radio" name="mode" value="befehle" defaultChecked={s.mode === "befehle"} /> <span><strong>Befehlsmodus – ohne KI-Schlüssel.</strong> Feste Befehle: Aufträge und Treffen anlegen, Übersichten, Geräte, Erinnerungen, Suche in Anleitungen, Soundboard. Kostenlos, kein Tageslimit nötig.</span></label>
          <label className="check"><input type="radio" name="mode" value="ki" defaultChecked={s.mode === "ki"} /> <span><strong>KI über einen Server-Schlüssel</strong> beim Hoster (für alle gemeinsam, mit Tageslimit). Versteht freie Sätze, fasst zusammen, wertet Bilder aus.</span></label>
          <Field label="Signalpult-Fernbedienungs-Code (optional)" name="signalpult_code" defaultValue={s.signalpult_code ?? ""} placeholder="z. B. k3x9m2p7qa-4711" hint="Im Signalpult: Einstellungen → Fernbedienung erlauben. Dort steht der Code „kanal-1234“. Steuern dürfen Personen mit dem Recht „Soundboard steuern“." />
        </ActionForm>
      </section>

      <section className="card" aria-labelledby="h-keys">
        <h2 id="h-keys" className="card__title">KI-Anbieter und Schlüssel</h2>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>Schlüssel werden nie in der App gespeichert, sondern nur als Umgebungsvariable beim Hoster (z. B. Vercel → Settings → Environment Variables). Danach einmal neu veröffentlichen (Redeploy).</p>
        <ul className="list">
          {PROVIDERS.map((p) => (
            <li key={p.key} className="list__row">
              <span><strong>{p.label}</strong> <code style={{ fontSize: 12 }}>{p.envVar}</code>{p.key === provider && <span className="chip chip--info" style={{ marginLeft: 6 }}>aktiv</span>}</span>
              <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <span className={`chip ${keys[p.key] ? "chip--ok" : "chip--neutral"}`}>{keys[p.key] ? "Schlüssel eingerichtet" : "kein Schlüssel"}</span>
                <a href={p.keyUrl} target="_blank" rel="noreferrer" style={{ fontSize: 13 }}>Schlüssel holen</a>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <div className="grid">
        <section className="card" aria-labelledby="h-allg">
          <h2 id="h-allg" className="card__title">Allgemein</h2>
          <ActionForm action={saveAiSettings} submitLabel="Speichern">
            <label className="check"><input type="checkbox" name="enabled" defaultChecked={s.enabled} /> KI eingeschaltet</label>
            <div className="form__row">
              <Field label="Name des Assistenten" name="assistant_name" required minLength={2} maxLength={40} defaultValue={s.assistant_name} />
            </div>
            <ProviderModelFields provider={provider} model={s.model} models={modelLists} keys={keys} />
            <div className="form__row">
              <Field label="Tageslimit (Anfragen pro Person)" name="daily_limit" type="number" min={0} max={10000} defaultValue={String(s.daily_limit)} hint="Administratoren und Owner sind unbegrenzt" />
              <Field label="Ein-Personen-Sperre (Minuten)" name="lock_minutes" type="number" min={1} max={30} defaultValue={String(s.lock_minutes)} hint="So lange bleibt AK Info nach der letzten Anfrage für andere gesperrt" />
            </div>
            <div className="field">
              <label htmlFor="instructions">Eigene Anweisungen an die KI (optional)</label>
              <textarea id="instructions" name="instructions" rows={4} maxLength={4000} defaultValue={s.instructions} placeholder="z. B. „Duze alle. Weise bei Aufträgen in der Aula auf die Bühnenschlüssel hin.“" />
            </div>
            {st?.quota_blocked && <label className="check"><input type="checkbox" name="clear_quota" /> Kontingent-Sperre jetzt aufheben</label>}
          </ActionForm>
          <ActionForm action={forceReleaseLock} submitLabel="Ein-Personen-Sperre sofort aufheben" variant="secondary" />
        </section>

        <section className="card" aria-labelledby="h-limits">
          <h2 id="h-limits" className="card__title">Limits pro Person</h2>
          <div className="table-wrap">
            <table className="table" style={{ minWidth: 420 }}>
              <thead><tr><th scope="col" style={{ width: "45%" }}>Person</th><th scope="col" style={{ width: "35%" }}>Limit</th><th scope="col" style={{ width: "20%" }}>Heute</th></tr></thead>
              <tbody>
                {persons.map((p) => (
                  <tr key={p.id}><th scope="row">{fullName(p)}</th><td>{effective(p)}</td><td>{perUser.get(p.id) ?? 0}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <ActionForm action={setUserLimit} submitLabel="Limit setzen" variant="secondary">
            <div className="form__row">
              <SelectField label="Person" name="user_id" required defaultValue="">
                <option value="" disabled>Bitte wählen</option>
                {persons.filter((p) => !p.is_owner && p.role?.key !== "admin").map((p) => <option key={p.id} value={p.id}>{fullName(p)}</option>)}
              </SelectField>
              <SelectField label="Art" name="mode" defaultValue="zahl">
                <option value="zahl">Eigene Zahl</option>
                <option value="unbegrenzt">Unbegrenzt</option>
                <option value="standard">Zurück auf Standard</option>
              </SelectField>
              <Field label="Anfragen pro Tag" name="limit" type="number" min={0} max={10000} defaultValue="10" />
            </div>
          </ActionForm>
        </section>
      </div>

      <section className="card" aria-labelledby="h-akt">
        <h2 id="h-akt" className="card__title">KI-Aktionsprotokoll</h2>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th scope="col" style={{ width: "18%" }}>Zeit</th><th scope="col" style={{ width: "18%" }}>Person</th><th scope="col" style={{ width: "48%" }}>Aktion</th><th scope="col" style={{ width: "16%" }}>Status</th></tr></thead>
            <tbody>
              {(actions ?? []).length === 0 && <tr><td colSpan={4} className="muted">Noch keine KI-Aktionen.</td></tr>}
              {(actions ?? []).map((a) => (
                <tr key={a.id}>
                  <td className="muted">{dtFmt.format(new Date(a.created_at))}</td>
                  <td>{name.get(a.user_id) ?? "–"}</td>
                  <th scope="row" style={{ fontWeight: 400 }}>{a.summary}</th>
                  <td><span className={`chip ${STATUS[a.status]?.[1] ?? "chip--neutral"}`}>{STATUS[a.status]?.[0] ?? a.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {errors.length > 0 && (
        <section className="card" aria-labelledby="h-fehler">
          <h2 id="h-fehler" className="card__title">Letzte Fehler</h2>
          <ul className="list">
            {errors.slice(0, 10).map((e, i) => <li key={i} className="list__row"><span style={{ fontSize: 13 }}>{e.error ?? "unbekannt"}</span><span className="muted" style={{ fontSize: 12 }}>{dtFmt.format(new Date(e.created_at))}</span></li>)}
          </ul>
        </section>
      )}
      <section className="card" aria-labelledby="h-wissen">
        <h2 id="h-wissen" className="card__title">Wissensablage (Anleitungen, Datenblätter)</h2>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>AK Info sucht darin Textstellen heraus („Was steht in der Anleitung zum Mischpult über …“). Eingescannte PDFs ohne Text können nicht durchsucht werden.</p>
        <KnowledgeUpload supabaseUrl={sbUrl} supabaseKey={publishableKey} />
        {(docs ?? []).length === 0 ? <p className="muted">Noch keine Dokumente.</p> : (
          <ul className="list">
            {(docs ?? []).map((d) => (
              <li key={d.id} className="list__row">
                <span>{d.title} <span className="muted" style={{ fontSize: 12 }}>· {dtFmt.format(new Date(d.created_at))}</span></span>
                <ActionForm action={deleteKnowledge} submitLabel="Löschen" pendingLabel="…" variant="danger" className="form">
                  <input type="hidden" name="doc_id" value={d.id} />
                </ActionForm>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
