import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { can, requireUser } from "@/lib/auth";
import { ORDER_STATUS, statusLabel } from "@/lib/orders";
import { customStatusesFor, overrideLabel } from "@/lib/status-labels";
import { createClient } from "@/lib/supabase/server";
import { TASK_STATUS, taskStatusLabel } from "@/lib/tasks";
import { saveCustomStatusDef, saveField, saveStatusNames } from "./actions";

export const metadata: Metadata = { title: "Eigene Felder und Status" };

const ENTITY_LABEL = { item: "Geräte", order: "Aufträge", task: "Aufgaben" } as const;
const KIND_LABEL: Record<string, string> = { text: "Text", zahl: "Zahl", datum: "Datum", janein: "Ja/Nein", auswahl: "Auswahl" };

interface Field { id: string; entity: "item" | "order" | "task"; label: string; kind: string; options: string[]; hint: string; active: boolean }

export default function CustomizePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Customize />
    </Suspense>
  );
}

async function Customize() {
  const user = await requireUser();
  if (!can(user, "system.view")) return <NoAccess permission="system.view" />;
  const owner = user.isOwner;
  const supabase = await createClient();
  const { data } = await supabase.from("custom_fields").select("id, entity, label, kind, options, hint, active").order("sort");
  const fields = (data ?? []) as Field[];
  const statusSets = [
    { entity: "order" as const, title: "Aufträge", list: ORDER_STATUS.map((s) => ({ key: s.key, std: s.label, cur: statusLabel(s.key) })) },
    { entity: "task" as const, title: "Aufgaben", list: TASK_STATUS.map((s) => ({ key: s.key, std: s.label, cur: taskStatusLabel(s.key) })) },
  ];

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/system">System</Link></p>
          <h1 className="page-title">Eigene Felder und Status</h1>
        </div>
      </header>
      {!owner && <p className="notice notice--info" style={{ margin: 0 }}>Ändern kann nur der Owner. Du siehst die aktuelle Einstellung.</p>}

      {(["item", "order", "task"] as const).map((entity) => {
        const list = fields.filter((f) => f.entity === entity);
        return (
          <section key={entity} className="card" aria-labelledby={`h-f-${entity}`}>
            <h2 id={`h-f-${entity}`} className="card__title">Zusatzfelder: {ENTITY_LABEL[entity]}</h2>
            {list.length === 0 && <p className="muted" style={{ margin: 0 }}>Noch keine eigenen Felder.</p>}
            {list.map((f) => (
              <details key={f.id}>
                <summary style={{ cursor: "pointer" }}>
                  <strong>{f.label}</strong> <span className="muted">({KIND_LABEL[f.kind]}{f.kind === "auswahl" ? `: ${f.options.join(", ")}` : ""})</span>{" "}
                  {!f.active && <span className="chip chip--neutral">ausgeblendet</span>}
                </summary>
                {owner && (
                  <ActionForm action={saveField} submitLabel="Speichern" variant="secondary">
                    <input type="hidden" name="id" value={f.id} />
                    <div className="field"><label htmlFor={`l-${f.id}`}>Name</label><input id={`l-${f.id}`} name="label" defaultValue={f.label} required maxLength={60} /></div>
                    {f.kind === "auswahl" && (
                      <div className="field"><label htmlFor={`o-${f.id}`}>Möglichkeiten (eine pro Zeile)</label><textarea id={`o-${f.id}`} name="options" rows={3} defaultValue={f.options.join("\n")} /></div>
                    )}
                    <div className="field"><label htmlFor={`h-${f.id}`}>Hinweis</label><input id={`h-${f.id}`} name="hint" defaultValue={f.hint} maxLength={200} /></div>
                    <label className="check"><input type="checkbox" name="active" defaultChecked={f.active} /> Feld anzeigen</label>
                  </ActionForm>
                )}
              </details>
            ))}
            {owner && (
              <details>
                <summary className="muted" style={{ cursor: "pointer", fontSize: 14 }}>+ Neues Feld für {ENTITY_LABEL[entity]}</summary>
                <ActionForm action={saveField} submitLabel="Feld anlegen">
                  <input type="hidden" name="entity" value={entity} />
                  <div className="field"><label htmlFor={`nl-${entity}`}>Name</label><input id={`nl-${entity}`} name="label" required maxLength={60} placeholder={entity === "item" ? "z. B. Kabellänge (m)" : entity === "order" ? "z. B. Strom vorhanden" : "z. B. Raum"} /></div>
                  <div className="field">
                    <label htmlFor={`nk-${entity}`}>Art</label>
                    <select id={`nk-${entity}`} name="kind" defaultValue="text">
                      {Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </div>
                  <div className="field"><label htmlFor={`no-${entity}`}>Möglichkeiten (nur bei „Auswahl“, eine pro Zeile)</label><textarea id={`no-${entity}`} name="options" rows={3} /></div>
                  <div className="field"><label htmlFor={`nh-${entity}`}>Hinweis (freiwillig)</label><input id={`nh-${entity}`} name="hint" maxLength={200} /></div>
                </ActionForm>
              </details>
            )}
          </section>
        );
      })}

      {statusSets.map((set) => {
        const customs = customStatusesFor(set.entity, false);
        return (
          <section key={set.entity} className="card" aria-labelledby={`h-s-${set.entity}`}>
            <h2 id={`h-s-${set.entity}`} className="card__title">Status: {set.title}</h2>
            {owner ? (
              <details>
                <summary className="muted" style={{ cursor: "pointer", fontSize: 14 }}>Vorhandene Status umbenennen</summary>
                <ActionForm action={saveStatusNames} submitLabel="Namen speichern" variant="secondary">
                  <input type="hidden" name="entity" value={set.entity} />
                  {set.list.map((s) => (
                    <div key={s.key} className="field">
                      <input type="hidden" name="status" value={s.key} />
                      <label htmlFor={`sn-${set.entity}-${s.key}`}>{s.std}</label>
                      <input id={`sn-${set.entity}-${s.key}`} name={`name_${s.key}`} defaultValue={overrideLabel(set.entity, s.key) ?? ""} placeholder={`leer = „${s.std}“`} maxLength={40} />
                    </div>
                  ))}
                </ActionForm>
              </details>
            ) : (
              <p className="muted" style={{ margin: 0, fontSize: 14 }}>{set.list.map((s) => s.cur).join(" · ")}</p>
            )}
            <h3 className="muted" style={{ fontSize: 14, margin: "8px 0 0" }}>Eigene Zusatzstatus</h3>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>Jeder Zusatzstatus gehört zu einem Grundstatus. Setzt man ihn, wechselt der Eintrag in diesen Grundstatus – Kalender, Erinnerungen und Statistiken bleiben dadurch richtig.</p>
            {customs.length === 0 && <p className="muted" style={{ margin: 0 }}>Noch keine.</p>}
            <ul className="list">
              {customs.map((c) => (
                <li key={c.id} className="list__row" style={{ flexDirection: "column", alignItems: "stretch" }}>
                  <span><strong>{c.label}</strong> <span className="muted">→ {set.entity === "order" ? statusLabel(c.base) : taskStatusLabel(c.base)}</span> {!c.active && <span className="chip chip--neutral">aus</span>}</span>
                  {owner && (
                    <ActionForm action={saveCustomStatusDef} submitLabel="Speichern" variant="secondary" className="form form--inline">
                      <input type="hidden" name="id" value={c.id} />
                      <input type="hidden" name="entity" value={c.entity} />
                      <input type="hidden" name="base" value={c.base} />
                      <div className="field"><label htmlFor={`cl-${c.id}`}>Name</label><input id={`cl-${c.id}`} name="label" defaultValue={c.label} required maxLength={40} /></div>
                      <label className="check"><input type="checkbox" name="active" defaultChecked={c.active} /> aktiv</label>
                    </ActionForm>
                  )}
                </li>
              ))}
            </ul>
            {owner && (
              <ActionForm action={saveCustomStatusDef} submitLabel="Zusatzstatus anlegen" variant="secondary">
                <input type="hidden" name="entity" value={set.entity} />
                <div className="field"><label htmlFor={`cn-${set.entity}`}>Name</label><input id={`cn-${set.entity}`} name="label" required maxLength={40} placeholder="z. B. Wartet auf Hausmeister" /></div>
                <div className="field">
                  <label htmlFor={`cb-${set.entity}`}>Gehört zum Grundstatus</label>
                  <select id={`cb-${set.entity}`} name="base" required>
                    {set.list.map((s) => <option key={s.key} value={s.key}>{s.cur}</option>)}
                  </select>
                </div>
              </ActionForm>
            )}
          </section>
        );
      })}
    </>
  );
}
