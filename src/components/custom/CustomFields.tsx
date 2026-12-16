import { ActionForm } from "@/components/form/ActionForm";
import { saveCustomStatus, saveCustomValues } from "@/app/custom-actions";
import { customStatusesFor, type StatusEntity } from "@/lib/status-labels";
import { createClient } from "@/lib/supabase/server";

interface Field {
  id: string;
  label: string;
  kind: "text" | "zahl" | "datum" | "janein" | "auswahl";
  options: string[];
  hint: string;
  active: boolean;
}

function show(f: Field, v: unknown): string {
  if (v === undefined || v === null || v === "") return "–";
  if (f.kind === "janein") return v ? "Ja" : "Nein";
  if (f.kind === "datum") return new Date(String(v)).toLocaleDateString("de-DE", { timeZone: "UTC" });
  if (f.kind === "zahl") return Number(v).toLocaleString("de-DE");
  return String(v);
}

/** Eigene Zusatzfelder (vom Owner angelegt) anzeigen und – mit Berechtigung – bearbeiten. */
export async function CustomFields({ entity, id, values, canEdit }: { entity: "item" | "order" | "task"; id: string; values: Record<string, unknown> | null; canEdit: boolean }) {
  const supabase = await createClient();
  const { data } = await supabase.from("custom_fields").select("id, label, kind, options, hint, active").eq("entity", entity).order("sort");
  const v = values ?? {};
  const fields = ((data ?? []) as Field[]).filter((f) => f.active || v[f.id] !== undefined);
  if (fields.length === 0) return null;
  const active = fields.filter((f) => f.active);

  return (
    <section className="card" aria-labelledby={`h-cf-${id}`}>
      <h2 id={`h-cf-${id}`} className="card__title">Zusatzfelder</h2>
      <dl className="dl">
        {fields.map((f) => <div key={f.id}><dt>{f.label}{!f.active ? " (ausgeblendet)" : ""}</dt><dd>{show(f, v[f.id])}</dd></div>)}
      </dl>
      {canEdit && active.length > 0 && (
        <details>
          <summary className="muted" style={{ cursor: "pointer", fontSize: 14 }}>Zusatzfelder bearbeiten</summary>
          <ActionForm action={saveCustomValues} submitLabel="Speichern" variant="secondary">
            <input type="hidden" name="entity" value={entity} />
            <input type="hidden" name="id" value={id} />
            {active.map((f) => {
              const name = `cf_${f.id}`;
              const cur = v[f.id];
              if (f.kind === "janein") {
                return <label key={f.id} className="check"><input type="checkbox" name={name} defaultChecked={cur === true} /> {f.label}</label>;
              }
              return (
                <div key={f.id} className="field">
                  <label htmlFor={`${name}-${id}`}>{f.label}</label>
                  {f.kind === "auswahl" ? (
                    <select id={`${name}-${id}`} name={name} defaultValue={cur === undefined ? "" : String(cur)}>
                      <option value="">–</option>
                      {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  ) : (
                    <input id={`${name}-${id}`} name={name} type={f.kind === "datum" ? "date" : f.kind === "zahl" ? "text" : "text"}
                      inputMode={f.kind === "zahl" ? "decimal" : undefined} maxLength={500}
                      defaultValue={cur === undefined || cur === null ? "" : String(cur)} />
                  )}
                  {f.hint && <span className="muted" style={{ fontSize: 12 }}>{f.hint}</span>}
                </div>
              );
            })}
          </ActionForm>
        </details>
      )}
    </section>
  );
}

/** Auswahl eines eigenen Zusatzstatus (setzt zugleich den passenden Grundstatus). Nichts anzeigen, wenn es keine gibt. */
export function CustomStatusForm({ entity, id, current, canEdit }: { entity: StatusEntity; id: string; current: string | null; canEdit: boolean }) {
  const list = customStatusesFor(entity);
  if (!canEdit || list.length === 0) return null;
  return (
    <ActionForm action={saveCustomStatus} submitLabel="Status setzen" variant="secondary" className="form form--inline">
      <input type="hidden" name="entity" value={entity} />
      <input type="hidden" name="id" value={id} />
      <div className="field">
        <label htmlFor={`cs-${id}`}>Eigener Status</label>
        <select id={`cs-${id}`} name="custom" defaultValue={current ?? ""}>
          <option value="">– keiner –</option>
          {list.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      </div>
    </ActionForm>
  );
}
