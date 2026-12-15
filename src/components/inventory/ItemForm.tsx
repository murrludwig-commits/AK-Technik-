import { ActionForm } from "@/components/form/ActionForm";
import { Field, SelectField } from "@/components/form/Field";
import { CONDITIONS } from "@/lib/inventory";
import type { Category, LocationRow } from "@/lib/inventory-data";
import { saveItem } from "@/app/inventar/actions";

export interface ItemValues {
  id?: string;
  name?: string;
  category_id?: string | null;
  location_id?: string | null;
  manufacturer?: string | null;
  model?: string | null;
  serial_number?: string | null;
  purchase_date?: string | null;
  purchase_price?: number | string | null;
  current_value?: number | string | null;
  condition?: string;
  description?: string;
  manual_url?: string | null;
  warranty_until?: string | null;
  warranty_note?: string | null;
  quantity?: number;
  min_stock?: number | null;
}

const v = (x: unknown) => (x === null || x === undefined ? "" : String(x));

/** Formular für Anlegen und Bearbeiten (alle Felder aus Konzept §7.2). */
export function ItemForm({ item, categories, locations }: { item?: ItemValues; categories: Category[]; locations: LocationRow[] }) {
  return (
    <ActionForm action={saveItem} submitLabel={item?.id ? "Änderungen speichern" : "Gerät anlegen"}>
      {item?.id && <input type="hidden" name="item_id" value={item.id} />}

      <fieldset className="fieldset">
        <legend>Grunddaten</legend>
        <Field label="Name" name="name" required maxLength={120} defaultValue={v(item?.name)} hint="Zum Beispiel „Funkmikrofon Handsender“" />
        <div className="form__row">
          <SelectField label="Kategorie" name="category_id" defaultValue={v(item?.category_id)}>
            <option value="">Keine</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </SelectField>
          <SelectField label="Lagerort" name="location_id" defaultValue={v(item?.location_id)}>
            <option value="">Kein fester Ort</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>{l.path}</option>
            ))}
          </SelectField>
          <SelectField label="Zustand" name="condition" defaultValue={item?.condition ?? "gut"}>
            {CONDITIONS.map((c) => (
              <option key={c.key} value={c.key}>{c.label}</option>
            ))}
          </SelectField>
        </div>
        <div className="form__row">
          <Field label="Stückzahl" name="quantity" type="number" min={0} max={999999} defaultValue={v(item?.quantity ?? 1)} hint="Für Kabel, Adapter usw. mehr als 1" />
          <Field label="Mindestbestand (optional)" name="min_stock" type="number" min={0} max={999999} defaultValue={v(item?.min_stock)} hint="Warnung, wenn weniger vorhanden" />
        </div>
      </fieldset>

      <fieldset className="fieldset">
        <legend>Hersteller und Kennzeichnung</legend>
        <div className="form__row">
          <Field label="Hersteller" name="manufacturer" maxLength={80} defaultValue={v(item?.manufacturer)} />
          <Field label="Modell" name="model" maxLength={80} defaultValue={v(item?.model)} />
          <Field label="Seriennummer" name="serial_number" maxLength={80} defaultValue={v(item?.serial_number)} />
        </div>
      </fieldset>

      <fieldset className="fieldset">
        <legend>Kauf, Wert und Garantie</legend>
        <div className="form__row">
          <Field label="Kaufdatum" name="purchase_date" type="date" defaultValue={v(item?.purchase_date)} />
          <Field label="Kaufpreis (€)" name="purchase_price" inputMode="decimal" defaultValue={v(item?.purchase_price)} placeholder="z. B. 149,90" />
          <Field label="Aktueller Wert (€, je Stück)" name="current_value" inputMode="decimal" defaultValue={v(item?.current_value)} />
        </div>
        <div className="form__row">
          <Field label="Garantie bis" name="warranty_until" type="date" defaultValue={v(item?.warranty_until)} />
          <Field label="Garantiehinweis" name="warranty_note" maxLength={500} defaultValue={v(item?.warranty_note)} />
        </div>
      </fieldset>

      <fieldset className="fieldset">
        <legend>Beschreibung, Anleitung und Foto</legend>
        <div className="field">
          <label htmlFor="description">Beschreibung</label>
          <textarea id="description" name="description" rows={4} maxLength={4000} defaultValue={v(item?.description)} />
        </div>
        <Field label="Link zur Bedienungsanleitung" name="manual_url" type="url" placeholder="https://…" defaultValue={v(item?.manual_url)} />
        <Field label={item?.id ? "Neues Foto (ersetzt das bisherige)" : "Foto"} name="photo" type="file" accept="image/jpeg,image/png,image/webp" hint="JPG, PNG oder WebP, max. 5 MB" />
      </fieldset>
    </ActionForm>
  );
}
