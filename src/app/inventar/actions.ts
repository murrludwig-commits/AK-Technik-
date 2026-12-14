"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { isCondition, LOCATION_KINDS } from "@/lib/inventory";
import { berlinLocalToIso } from "@/lib/time";
import { checkUuid, friendlyError, text } from "@/lib/validation";

/** Gerätefelder aus dem Formular lesen und prüfen. */
function itemPayload(form: FormData): { ok: true; value: Record<string, string> } | { ok: false; error: string } {
  const v: Record<string, string> = {};
  const name = text(form, "name");
  if (!name) return { ok: false, error: "Bitte einen Namen eingeben." };
  if (name.length > 120) return { ok: false, error: "Der Name ist zu lang (max. 120 Zeichen)." };
  v.name = name;

  for (const key of ["category_id", "location_id"]) {
    const s = text(form, key);
    if (s && !checkUuid(s).ok) return { ok: false, error: "Ungültige Auswahl." };
    v[key] = s;
  }
  for (const [key, max] of [["manufacturer", 80], ["model", 80], ["serial_number", 80], ["warranty_note", 500]] as const) {
    const s = text(form, key);
    if (s.length > max) return { ok: false, error: `Ein Feld ist zu lang (max. ${max} Zeichen).` };
    v[key] = s;
  }
  const description = text(form, "description");
  if (description.length > 4000) return { ok: false, error: "Die Beschreibung ist zu lang." };
  v.description = description;

  for (const key of ["purchase_date", "warranty_until"]) {
    const s = text(form, key);
    if (s && !/^\d{4}-\d{2}-\d{2}$/.test(s)) return { ok: false, error: "Bitte ein gültiges Datum eingeben." };
    v[key] = s;
  }
  for (const key of ["purchase_price", "current_value"]) {
    const s = text(form, key).replace(",", ".");
    if (s && !/^\d{1,8}(\.\d{1,2})?$/.test(s)) return { ok: false, error: "Preise bitte als Zahl, z. B. 149,90." };
    v[key] = s;
  }
  for (const key of ["quantity", "min_stock"]) {
    const s = text(form, key);
    if (s && !/^\d{1,6}$/.test(s)) return { ok: false, error: "Stückzahlen bitte als ganze Zahl." };
    v[key] = s;
  }
  if (!v.quantity) v.quantity = "1";

  const condition = text(form, "condition") || "gut";
  if (!isCondition(condition)) return { ok: false, error: "Ungültiger Zustand." };
  v.condition = condition;

  const url = text(form, "manual_url");
  if (url && !/^https?:\/\/\S{3,490}$/.test(url)) return { ok: false, error: "Die Anleitung muss ein Link mit http(s):// sein." };
  v.manual_url = url;
  return { ok: true, value: v };
}

export async function saveItem(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const idRaw = text(form, "item_id");
  const id = idRaw ? checkUuid(idRaw) : null;
  if (id && !id.ok) return fail(id.error);
  const payload = itemPayload(form);
  if (!payload.ok) return fail(payload.error);

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_item", { p_id: id?.value ?? null, p: payload.value });
  if (error) return fail(friendlyError(error.message));
  const itemId = data as string;

  const photo = form.get("photo");
  if (photo instanceof File && photo.size > 0) {
    const err = await uploadPhoto(itemId, photo);
    if (err) return fail(`Gespeichert, aber das Foto konnte nicht hochgeladen werden: ${err}`);
  }
  revalidatePath("/inventar");
  redirect(`/inventar/${itemId}`);
}

const PHOTO_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

async function uploadPhoto(itemId: string, file: File): Promise<string | null> {
  const ext = PHOTO_TYPES[file.type];
  if (!ext) return "Nur JPG, PNG oder WebP.";
  if (file.size > 5 * 1024 * 1024) return "Das Foto ist größer als 5 MB.";
  const supabase = await createClient();
  const path = `${itemId}/${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from("inventory-photos").upload(path, file, { contentType: file.type, upsert: false });
  if (error) return friendlyError(error.message);
  const { data: old } = await supabase.from("items").select("photo_path").eq("id", itemId).maybeSingle();
  const { error: rpcError } = await supabase.rpc("set_item_photo", { p_id: itemId, p_path: path });
  if (rpcError) return friendlyError(rpcError.message);
  if (old?.photo_path) await supabase.storage.from("inventory-photos").remove([old.photo_path]);
  return null;
}

/** Bestätigungen, die oben auf der Geräteseite erscheinen (das auslösende Formular verschwindet oft). */
export type ItemNotice = "ausgeliehen" | "zurueckgegeben" | "storniert" | "archiviert" | "wiederhergestellt";

function done(id: string, notice: ItemNotice): never {
  redirect(`/inventar/${id}?ok=${notice}`);
}

function itemId(form: FormData) {
  return checkUuid(text(form, "item_id"));
}

async function rpc(fn: string, args: Record<string, unknown>, path: string): Promise<string | null> {
  const supabase = await createClient();
  const { error } = await supabase.rpc(fn, args);
  if (error) return friendlyError(error.message);
  revalidatePath(path);
  return null;
}

export async function changeCondition(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = itemId(form);
  if (!id.ok) return fail(id.error);
  const condition = text(form, "condition");
  if (!isCondition(condition)) return fail("Bitte einen Zustand wählen.");
  const err = await rpc("set_item_condition", { p_id: id.value, p_condition: condition, p_note: text(form, "note").slice(0, 300) }, `/inventar/${id.value}`);
  return err ? fail(err) : ok("Zustand gespeichert.");
}

export async function moveItem(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = itemId(form);
  if (!id.ok) return fail(id.error);
  const loc = text(form, "location_id");
  if (loc && !checkUuid(loc).ok) return fail("Ungültiger Lagerort.");
  const err = await rpc("move_item", { p_id: id.value, p_location: loc || null }, `/inventar/${id.value}`);
  return err ? fail(err) : ok("Gerät verschoben.");
}

export async function loanItem(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = itemId(form);
  if (!id.ok) return fail(id.error);
  const borrower = text(form, "borrower_id");
  if (borrower && !checkUuid(borrower).ok) return fail("Ungültige Person.");
  const name = text(form, "borrower_name").slice(0, 120);
  if (!borrower && !name) return fail("Bitte auswählen oder eintragen, wer ausleiht.");
  const qty = Number(text(form, "quantity") || "1");
  if (!Number.isInteger(qty) || qty < 1) return fail("Bitte eine gültige Menge eingeben.");
  const due = text(form, "due_at");
  if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) return fail("Bitte ein gültiges Rückgabedatum wählen.");
  const err = await rpc(
    "loan_item",
    { p_id: id.value, p_borrower: borrower || null, p_borrower_name: borrower ? null : name, p_quantity: qty, p_due: due || null, p_note: text(form, "note").slice(0, 300) },
    `/inventar/${id.value}`,
  );
  return err ? fail(err) : done(id.value, "ausgeliehen");
}

export async function returnLoan(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const loan = checkUuid(text(form, "loan_id"));
  if (!loan.ok) return fail(loan.error);
  const condition = text(form, "condition");
  if (condition && !isCondition(condition)) return fail("Ungültiger Zustand.");
  const item = checkUuid(text(form, "item_id"));
  if (!item.ok) return fail(item.error);
  const err = await rpc("return_loan", { p_loan: loan.value, p_condition: condition || null, p_note: text(form, "note").slice(0, 300) }, `/inventar/${item.value}`);
  return err ? fail(err) : done(item.value, "zurueckgegeben");
}

export async function reserveItem(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = itemId(form);
  if (!id.ok) return fail(id.error);
  const from = berlinLocalToIso(text(form, "from"));
  const to = berlinLocalToIso(text(form, "to"));
  if (!from || !to) return fail("Bitte Beginn und Ende angeben.");
  const purpose = text(form, "purpose").slice(0, 200);
  if (!purpose) return fail("Bitte den Zweck angeben.");
  const qty = Number(text(form, "quantity") || "1");
  if (!Number.isInteger(qty) || qty < 1) return fail("Bitte eine gültige Menge eingeben.");
  const err = await rpc(
    "reserve_item",
    { p_id: id.value, p_from: from, p_to: to, p_purpose: purpose, p_quantity: qty, p_for: null },
    `/inventar/${id.value}`,
  );
  return err ? fail(err) : ok("Reservierung gespeichert.");
}

export async function cancelReservation(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const res = checkUuid(text(form, "reservation_id"));
  if (!res.ok) return fail(res.error);
  const item = checkUuid(text(form, "item_id"));
  if (!item.ok) return fail(item.error);
  const err = await rpc("cancel_reservation", { p_res: res.value }, `/inventar/${item.value}`);
  return err ? fail(err) : done(item.value, "storniert");
}

export async function archiveItem(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = itemId(form);
  if (!id.ok) return fail(id.error);
  const archive = text(form, "archive") === "1";
  const err = await rpc("archive_item", { p_id: id.value, p_archive: archive }, `/inventar/${id.value}`);
  return err ? fail(err) : done(id.value, archive ? "archiviert" : "wiederhergestellt");
}

export async function removePhoto(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = itemId(form);
  if (!id.ok) return fail(id.error);
  const supabase = await createClient();
  const { data } = await supabase.from("items").select("photo_path").eq("id", id.value).maybeSingle();
  const { error } = await supabase.rpc("set_item_photo", { p_id: id.value, p_path: null });
  if (error) return fail(friendlyError(error.message));
  if (data?.photo_path) await supabase.storage.from("inventory-photos").remove([data.photo_path]);
  revalidatePath(`/inventar/${id.value}`);
  return ok("Foto entfernt.");
}

// ---------------- Stammdaten ----------------

export async function saveCategory(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const idRaw = text(form, "category_id");
  if (idRaw && !checkUuid(idRaw).ok) return fail("Ungültige Kategorie.");
  const name = text(form, "name");
  if (name.length < 2 || name.length > 60) return fail("Der Name braucht 2 bis 60 Zeichen.");
  const err = await rpc("save_category", { p_id: idRaw || null, p_name: name, p_description: text(form, "description").slice(0, 200) }, "/inventar/stammdaten");
  if (err) return fail(/duplicate|unique/i.test(err) ? "Diese Kategorie gibt es schon." : err);
  return ok(idRaw ? "Kategorie gespeichert." : `Kategorie „${name}“ angelegt.`);
}

export async function deleteCategory(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = checkUuid(text(form, "category_id"));
  if (!id.ok) return fail(id.error);
  const err = await rpc("delete_category", { p_id: id.value }, "/inventar/stammdaten");
  return err ? fail(err) : ok("Kategorie gelöscht.");
}

export async function saveLocation(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const parent = text(form, "parent_id");
  if (parent && !checkUuid(parent).ok) return fail("Ungültiger übergeordneter Ort.");
  const name = text(form, "name");
  if (name.length < 1 || name.length > 60) return fail("Der Name braucht 1 bis 60 Zeichen.");
  const kind = text(form, "kind") || "lager";
  if (!LOCATION_KINDS.some((k) => k.key === kind)) return fail("Ungültige Art.");
  const err = await rpc("save_location", { p_id: null, p_parent: parent || null, p_name: name, p_kind: kind, p_description: "" }, "/inventar/stammdaten");
  if (err) return fail(/duplicate|unique/i.test(err) ? "Einen Ort mit diesem Namen gibt es hier schon." : err);
  return ok(`Lagerort „${name}“ angelegt.`);
}

export async function deleteLocation(_p: ActionResult, form: FormData): Promise<ActionResult> {
  const id = checkUuid(text(form, "location_id"));
  if (!id.ok) return fail(id.error);
  const err = await rpc("delete_location", { p_id: id.value }, "/inventar/stammdaten");
  return err ? fail(err) : ok("Lagerort gelöscht.");
}

// ---------------- Scannen ----------------

export interface ScanHit {
  code: string;
  found: boolean;
  id?: string;
  name?: string;
  inventoryNumber?: string;
  condition?: string;
}

/** Gescannte Kennung auflösen (für Mehrfachscan). Nur mit inventory.view (RLS). */
export async function lookupCode(code: string): Promise<ScanHit> {
  const clean = code.trim().slice(0, 64);
  if (!/^[A-Za-z0-9-]+$/.test(clean)) return { code: clean, found: false };
  const supabase = await createClient();
  const { data: id } = await supabase.rpc("resolve_tag", { p_code: clean });
  if (!id) return { code: clean, found: false };
  const { data } = await supabase.from("items").select("id, name, inventory_number, condition").eq("id", id as string).maybeSingle();
  if (!data) return { code: clean, found: false };
  return { code: clean, found: true, id: data.id, name: data.name, inventoryNumber: data.inventory_number, condition: data.condition };
}
