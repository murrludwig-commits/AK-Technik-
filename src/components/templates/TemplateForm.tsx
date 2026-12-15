import { ActionForm } from "@/components/form/ActionForm";
import { Field, SelectField } from "@/components/form/Field";
import { saveTemplate } from "@/app/vorlagen/actions";
import { EXTRA_ITEM_ROWS, type TemplateContent, type TemplateKind } from "@/lib/templates";

interface Existing {
  id: string; title: string; description: string; scope: string; content: TemplateContent;
}

/**
 * Formular für neue und bestehende Vorlagen. Die Felder richten sich nach der Verwendung (kind).
 * Gespeichert wird immer eine neue Version; gemeinsame Änderungen ohne Freigaberecht gehen zur Freigabe.
 */
export function TemplateForm({
  kind, typeId, existing, canShared, approver, orderTypes = [], items = [],
}: {
  kind: TemplateKind;
  typeId?: string;
  existing?: Existing;
  canShared: boolean;
  approver: boolean;
  orderTypes?: { id: string; name: string }[];
  items?: { id: string; name: string; inventory_number: string; quantity: number }[];
}) {
  const c: TemplateContent = existing?.content ?? { checklist: [], body: "" };
  const itemRows = [...(c.items ?? []), ...Array.from({ length: EXTRA_ITEM_ROWS }, () => ({ item_id: "", qty: 1 }))];
  const sharedNeedsReview = !approver;

  return (
    <ActionForm action={saveTemplate} submitLabel={existing ? "Neue Version speichern" : "Vorlage anlegen"}>
      {existing && <input type="hidden" name="template_id" value={existing.id} />}
      {typeId && <input type="hidden" name="type_id" value={typeId} />}
      <input type="hidden" name="kind" value={kind} />

      <Field label="Name" name="title" required minLength={2} maxLength={120} defaultValue={existing?.title} />
      <div className="field">
        <label htmlFor="tpl-desc">Kurzbeschreibung (optional)</label>
        <input id="tpl-desc" name="description" maxLength={500} defaultValue={existing?.description} />
      </div>

      {!existing && (
        <fieldset className="fieldset">
          <legend>Wer soll die Vorlage sehen?</legend>
          <label className="check"><input type="radio" name="scope" value="privat" defaultChecked /> Nur ich (privat)</label>
          {canShared && (
            <label className="check">
              <input type="radio" name="scope" value="gemeinsam" /> Alle im AK (gemeinsame Bibliothek)
              {sharedNeedsReview && <span className="muted"> – wird erst nach Freigabe durch einen Admin sichtbar</span>}
            </label>
          )}
        </fieldset>
      )}
      {existing?.scope === "gemeinsam" && sharedNeedsReview && (
        <p className="notice notice--info">Gemeinsame Vorlage: Deine Änderung wird erst nach der Freigabe durch einen Admin für alle sichtbar.</p>
      )}

      {kind === "auftrag" && (
        <>
          <h2 className="form__section">Auftrag</h2>
          <div className="form__row">
            <SelectField label="Auftragsart" name="order_type_id" defaultValue={c.type_id ?? ""}>
              <option value="">– keine –</option>
              {orderTypes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </SelectField>
            <SelectField label="Priorität" name="priority" defaultValue={c.priority ?? "mittel"}>
              <option value="niedrig">Niedrig</option>
              <option value="mittel">Mittel</option>
              <option value="hoch">Hoch</option>
              <option value="dringend">Dringend</option>
            </SelectField>
            <Field label="Ort" name="location" maxLength={120} defaultValue={c.location} />
            <Field label="Auftraggeber" name="client" maxLength={120} defaultValue={c.client} />
            <Field label="Übliche Beginnzeit" name="start_time" type="time" defaultValue={c.start_time ?? ""} hint="Kann beim Anlegen geändert werden" />
            <Field label="Dauer (Minuten)" name="duration_min" type="number" min={15} max={1440} step={5} defaultValue={c.duration_min ?? 120} />
            <Field label="Aufbau vorher (Minuten)" name="setup_min" type="number" min={0} max={720} step={5} defaultValue={c.setup_min ?? 0} />
            <Field label="Abbau danach (Minuten)" name="teardown_min" type="number" min={0} max={720} step={5} defaultValue={c.teardown_min ?? 0} />
          </div>
        </>
      )}

      {kind !== "checkliste" && (
        <div className="field">
          <label htmlFor="tpl-body">{kind === "nachricht" ? "Nachrichtentext" : kind === "auftrag" ? "Beschreibung" : "Text"}</label>
          <textarea id="tpl-body" name="body" rows={kind === "dokument" ? 10 : 5} maxLength={8000} defaultValue={c.body}
            required={kind === "nachricht"} />
        </div>
      )}

      {kind === "auftrag" && (
        <>
          <div className="field">
            <label htmlFor="tpl-req">Technische Anforderungen</label>
            <textarea id="tpl-req" name="requirements" rows={3} maxLength={4000} defaultValue={c.requirements} />
          </div>
          <div className="field">
            <label htmlFor="tpl-plan">Aufbauplan</label>
            <textarea id="tpl-plan" name="setup_plan" rows={3} maxLength={4000} defaultValue={c.setup_plan} />
          </div>
          <fieldset className="fieldset">
            <legend>Geräte, die reserviert werden sollen</legend>
            {items.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>Im Inventar sind noch keine Geräte erfasst (oder dir fehlt das Recht, sie zu sehen).</p>
            ) : (
              itemRows.map((row, i) => (
                <div key={i} className="tpl-item-row">
                  <div className="field" style={{ flex: "1 1 220px" }}>
                    <label htmlFor={`item_${i}`}>Gerät {i + 1}</label>
                    <select id={`item_${i}`} name={`item_${i}`} defaultValue={row.item_id}>
                      <option value="">– keins –</option>
                      {items.map((it) => <option key={it.id} value={it.id}>{it.name} ({it.inventory_number}{it.quantity > 1 ? `, ${it.quantity} Stück` : ""})</option>)}
                    </select>
                  </div>
                  <div className="field" style={{ flex: "0 0 96px" }}>
                    <label htmlFor={`qty_${i}`}>Menge</label>
                    <input id={`qty_${i}`} name={`qty_${i}`} type="number" min={1} max={500} defaultValue={row.qty} />
                  </div>
                </div>
              ))
            )}
            <span className="field__hint">Beim Anlegen eines Auftrags werden diese Geräte reserviert, sofern sie frei sind. Für mehr Geräte erst speichern, dann erneut bearbeiten.</span>
          </fieldset>
        </>
      )}

      {kind !== "nachricht" && (
        <div className="field">
          <label htmlFor="tpl-check">Checkliste – ein Punkt pro Zeile</label>
          <textarea id="tpl-check" name="checklist" rows={kind === "checkliste" ? 10 : 6} defaultValue={c.checklist.join("\n")}
            required={kind === "checkliste"} placeholder={"Mikrofone testen\nBatterien prüfen\nKabel abkleben"} />
          <span className="field__hint">Höchstens 100 Punkte à 200 Zeichen.</span>
        </div>
      )}
      {kind === "checkliste" && (
        <div className="field">
          <label htmlFor="tpl-body">Hinweise (optional)</label>
          <textarea id="tpl-body" name="body" rows={3} maxLength={8000} defaultValue={c.body} />
        </div>
      )}
    </ActionForm>
  );
}
