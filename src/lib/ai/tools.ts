import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { can, type CurrentUser } from "@/lib/auth";
import { CALENDARS } from "@/lib/calendar";
import { CONDITIONS, conditionLabel, isCondition } from "@/lib/inventory";
import { PRIORITIES, statusLabel } from "@/lib/orders";
import { TASK_DONE, taskStatusLabel } from "@/lib/tasks";
import { berlinLocalToIso, isoToBerlinLocal } from "@/lib/time";
import type { FunctionDeclaration } from "./gemini";
import { COMMAND_TOOLS } from "@/lib/commands/engine";

export interface ToolContext {
  supabase: SupabaseClient;
  user: CurrentUser;
}

type Args = Record<string, unknown>;

interface ReadTool {
  kind: "read";
  decl: FunctionDeclaration;
  permission?: string;
  run(args: Args, ctx: ToolContext): Promise<unknown>;
}

interface WriteTool {
  kind: "write";
  decl: FunctionDeclaration;
  permission: string;
  /** Prüft und bereitet vor. Gibt eine verständliche Zusammenfassung für die Bestätigung zurück. */
  prepare(args: Args, ctx: ToolContext): Promise<{ ok: true; summary: string; args: Args } | { ok: false; error: string }>;
  execute(args: Args, ctx: ToolContext): Promise<{ ok: true; message: string; link?: string } | { ok: false; error: string }>;
}

export type Tool = ReadTool | WriteTool;

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const fmt = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const when = (iso: string) => fmt.format(new Date(iso));

/** „2027-03-10T18:00“ (deutsche Zeit) → ISO; akzeptiert auch Sekunden oder Leerzeichen. */
function localToIso(v: unknown): string | null {
  const s = str(v, 30).replace(" ", "T").slice(0, 16);
  return berlinLocalToIso(s);
}

async function itemByNumber(supabase: SupabaseClient, nr: unknown) {
  const n = str(nr, 40).toUpperCase();
  if (!n) return null;
  const { data } = await supabase.from("items").select("id, name, inventory_number, quantity, condition").eq("inventory_number", n).maybeSingle();
  return data;
}

async function orderByNumber(supabase: SupabaseClient, nr: unknown) {
  const n = str(nr, 40).toUpperCase();
  if (!n) return null;
  const { data } = await supabase.from("orders").select("*").eq("order_number", n).maybeSingle();
  return data;
}

// ===================================================================
// Lesende Werkzeuge (laufen sofort, nur mit den Rechten des Benutzers)
// ===================================================================

const inventarSuchen: ReadTool = {
  kind: "read",
  permission: "inventory.view",
  decl: {
    name: "inventar_suchen",
    description: "Sucht Geräte im Inventar nach Name, Hersteller, Modell oder Inventarnummer. Liefert Zustand, Bestand, verfügbare Menge und Lagerort.",
    parameters: {
      type: "object",
      properties: {
        suchbegriff: { type: "string", description: "Suchbegriff, leer für alle" },
        zustand: { type: "string", enum: CONDITIONS.map((c) => c.key), description: "Optional nur Geräte in diesem Zustand" },
      },
    },
  },
  async run(args, { supabase }) {
    let q = supabase.from("items").select("id, name, inventory_number, manufacturer, model, condition, quantity, location_id").is("archived_at", null).order("name").limit(25);
    const term = str(args.suchbegriff, 60).replace(/[,()*%\\]/g, " ");
    if (term) q = q.or(`name.ilike.*${term}*,inventory_number.ilike.*${term}*,manufacturer.ilike.*${term}*,model.ilike.*${term}*`);
    const z = str(args.zustand, 20);
    if (isCondition(z)) q = q.eq("condition", z);
    const [{ data: items, error }, { data: loans }, { data: locs }] = await Promise.all([
      q,
      supabase.from("loans").select("item_id, quantity").is("returned_at", null),
      supabase.from("locations").select("id, name"),
    ]);
    if (error) return { fehler: error.message };
    const out = new Map<string, number>();
    for (const l of loans ?? []) out.set(l.item_id, (out.get(l.item_id) ?? 0) + l.quantity);
    const locName = new Map((locs ?? []).map((l) => [l.id, l.name]));
    return {
      anzahl: items?.length ?? 0,
      geraete: (items ?? []).map((i) => ({
        inventarnummer: i.inventory_number, name: i.name, hersteller: i.manufacturer, modell: i.model,
        zustand: conditionLabel(i.condition), bestand: i.quantity, verfuegbar: Math.max(i.quantity - (out.get(i.id) ?? 0), 0),
        lagerort: i.location_id ? locName.get(i.location_id) ?? null : null,
      })),
    };
  },
};

const inventarUebersicht: ReadTool = {
  kind: "read",
  permission: "inventory.view",
  decl: { name: "inventar_uebersicht", description: "Kennzahlen des Inventars: Anzahl Geräte, Gesamtwert, ausgeliehen, überfällig, defekt, vermisst, unter Mindestbestand.", parameters: { type: "object", properties: {} } },
  async run(_a, { supabase }) {
    const { data, error } = await supabase.rpc("inventory_overview");
    return error ? { fehler: error.message } : data;
  },
};

const geraetVerfuegbarkeit: ReadTool = {
  kind: "read",
  permission: "inventory.view",
  decl: {
    name: "geraet_verfuegbarkeit",
    description: "Prüft, ob ein Gerät in einem Zeitraum frei ist (Reservierungen).",
    parameters: {
      type: "object",
      properties: {
        inventarnummer: { type: "string", description: "z. B. INV-00012" },
        von: { type: "string", description: "Beginn, deutsche Zeit, Format JJJJ-MM-TTTHH:MM" },
        bis: { type: "string", description: "Ende, deutsche Zeit, Format JJJJ-MM-TTTHH:MM" },
      },
      required: ["inventarnummer", "von", "bis"],
    },
  },
  async run(args, { supabase }) {
    const item = await itemByNumber(supabase, args.inventarnummer);
    if (!item) return { fehler: "Gerät nicht gefunden" };
    const von = localToIso(args.von);
    const bis = localToIso(args.bis);
    if (!von || !bis) return { fehler: "Ungültiger Zeitraum" };
    const { data } = await supabase.from("reservations").select("quantity, purpose, period").eq("item_id", item.id).is("cancelled_at", null)
      .filter("period", "ov", `[${von},${bis})`);
    const used = (data ?? []).reduce((s, r) => s + r.quantity, 0);
    return { geraet: item.name, bestand: item.quantity, reserviert: used, frei: Math.max(item.quantity - used, 0), zustand: conditionLabel(item.condition), belegt_durch: (data ?? []).map((r) => r.purpose) };
  },
};

const auftraegeAuflisten: ReadTool = {
  kind: "read",
  decl: {
    name: "auftraege_auflisten",
    description: "Listet Aufträge/Veranstaltungen in einem Zeitraum (Standard: ab heute). Nur Aufträge, die der Benutzer sehen darf.",
    parameters: {
      type: "object",
      properties: {
        von: { type: "string", description: "Optional, Format JJJJ-MM-TT" },
        bis: { type: "string", description: "Optional, Format JJJJ-MM-TT" },
        nur_meine: { type: "boolean", description: "Nur Aufträge, bei denen der Benutzer verantwortlich oder im Team ist" },
      },
    },
  },
  async run(args, { supabase, user }) {
    const von = /^\d{4}-\d{2}-\d{2}$/.test(str(args.von)) ? berlinLocalToIso(`${str(args.von)}T00:00`) : new Date().toISOString();
    let q = supabase.from("orders").select("order_number, title, status, priority, location, starts_at, ends_at, lead_id, order_members(user_id)").gte("ends_at", von!).order("starts_at").limit(30);
    if (/^\d{4}-\d{2}-\d{2}$/.test(str(args.bis))) q = q.lt("starts_at", berlinLocalToIso(`${str(args.bis)}T23:59`)!);
    const { data, error } = await q;
    if (error) return { fehler: error.message };
    let rows = data ?? [];
    if (args.nur_meine === true) rows = rows.filter((o) => o.lead_id === user.id || (o.order_members as { user_id: string }[]).some((m) => m.user_id === user.id));
    return { anzahl: rows.length, auftraege: rows.map((o) => ({ nummer: o.order_number, titel: o.title, status: statusLabel(o.status), prioritaet: o.priority, ort: o.location, beginn: when(o.starts_at), ende: when(o.ends_at) })) };
  },
};

const auftragDetails: ReadTool = {
  kind: "read",
  decl: {
    name: "auftrag_details",
    description: "Details eines Auftrags: Zeiten, Ort, Team, reservierte Geräte, Checkliste, Konflikte.",
    parameters: { type: "object", properties: { auftragsnummer: { type: "string", description: "z. B. A-00003" } }, required: ["auftragsnummer"] },
  },
  async run(args, { supabase }) {
    const o = await orderByNumber(supabase, args.auftragsnummer);
    if (!o) return { fehler: "Auftrag nicht gefunden oder keine Berechtigung" };
    const [{ data: members }, { data: cl }, { data: res }, { data: conflicts }, { data: people }] = await Promise.all([
      supabase.from("order_members").select("user_id, task").eq("order_id", o.id),
      supabase.from("order_checklist").select("text, done").eq("order_id", o.id).order("sort"),
      supabase.from("reservations").select("quantity, item:items(name, inventory_number)").eq("order_id", o.id).is("cancelled_at", null),
      supabase.rpc("order_conflicts", { p_order: o.id }),
      supabase.rpc("active_members"),
    ]);
    const names = new Map(((people ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
    return {
      nummer: o.order_number, titel: o.title, status: statusLabel(o.status), prioritaet: o.priority, ort: o.location, auftraggeber: o.client,
      beginn: when(o.starts_at), ende: when(o.ends_at), aufbau_ab: o.setup_from ? when(o.setup_from) : null, abbau_bis: o.teardown_until ? when(o.teardown_until) : null,
      verantwortlich: o.lead_id ? names.get(o.lead_id) ?? "Mitglied" : null,
      team: (members ?? []).map((m) => ({ name: names.get(m.user_id) ?? "Mitglied", aufgabe: m.task })),
      geraete: (res ?? []).map((r) => ({ ...(r.item as unknown as { name: string; inventory_number: string }), menge: r.quantity })),
      checkliste: (cl ?? []).map((c) => `${c.done ? "[x]" : "[ ]"} ${c.text}`),
      konflikte: ((conflicts ?? []) as { text: string }[]).map((c) => c.text),
      technische_anforderungen: o.requirements || null,
    };
  },
};

const termineAuflisten: ReadTool = {
  kind: "read",
  permission: "calendar.view",
  decl: {
    name: "termine_auflisten",
    description: "Termine aus den drei Kalendern (AK-Technik, Veranstaltungen, Schuljahr) in einem Zeitraum.",
    parameters: {
      type: "object",
      properties: { von: { type: "string", description: "Format JJJJ-MM-TT" }, bis: { type: "string", description: "Format JJJJ-MM-TT" } },
      required: ["von", "bis"],
    },
  },
  async run(args, { supabase }) {
    const von = berlinLocalToIso(`${str(args.von, 10)}T00:00`);
    const bis = berlinLocalToIso(`${str(args.bis, 10)}T23:59`);
    if (!von || !bis) return { fehler: "Ungültiger Zeitraum" };
    const { data, error } = await supabase.from("events").select("title, calendar_key, kind, starts_at, ends_at, all_day, location, cancelled")
      .lt("starts_at", bis).gte("ends_at", von).order("starts_at").limit(60);
    if (error) return { fehler: error.message };
    const cal = new Map<string, string>(CALENDARS.map((c) => [c.key, c.name]));
    return { anzahl: data?.length ?? 0, termine: (data ?? []).map((e) => ({ titel: e.title, kalender: cal.get(e.calendar_key), beginn: e.all_day ? "ganztägig ab " + when(e.starts_at).slice(0, 15) : when(e.starts_at), ende: when(e.ends_at), ort: e.location, abgesagt: e.cancelled })) };
  },
};

// ===================================================================
// Ändernde Werkzeuge (nur Vorschlag, Ausführung erst nach Bestätigung)
// ===================================================================

const auftragAnlegen: WriteTool = {
  kind: "write",
  permission: "orders.create",
  decl: {
    name: "auftrag_anlegen",
    description: "Schlägt vor, einen neuen Auftrag anzulegen. Wird erst nach Bestätigung durch den Benutzer ausgeführt.",
    parameters: {
      type: "object",
      properties: {
        titel: { type: "string" },
        beginn: { type: "string", description: "Deutsche Zeit, JJJJ-MM-TTTHH:MM" },
        ende: { type: "string", description: "Deutsche Zeit, JJJJ-MM-TTTHH:MM" },
        ort: { type: "string" },
        aufbau_ab: { type: "string", description: "Optional, deutsche Zeit, JJJJ-MM-TTTHH:MM" },
        abbau_bis: { type: "string", description: "Optional, deutsche Zeit, JJJJ-MM-TTTHH:MM" },
        beschreibung: { type: "string" },
        technische_anforderungen: { type: "string" },
      },
      required: ["titel", "beginn", "ende"],
    },
  },
  async prepare(args) {
    const titel = str(args.titel, 120);
    const beginn = localToIso(args.beginn);
    const ende = localToIso(args.ende);
    if (titel.length < 2) return { ok: false, error: "Titel fehlt" };
    if (!beginn || !ende || ende <= beginn) return { ok: false, error: "Ungültige Zeiten" };
    const aufbau = args.aufbau_ab ? localToIso(args.aufbau_ab) : null;
    const abbau = args.abbau_bis ? localToIso(args.abbau_bis) : null;
    if ((aufbau && aufbau > beginn) || (abbau && abbau < ende)) return { ok: false, error: "Aufbau muss vor Beginn, Abbau nach Ende liegen" };
    const clean = { titel, beginn, ende, ort: str(args.ort, 120), aufbau_ab: aufbau, abbau_bis: abbau, beschreibung: str(args.beschreibung, 4000), technische_anforderungen: str(args.technische_anforderungen, 4000) };
    return { ok: true, args: clean, summary: `Auftrag „${titel}“ anlegen: ${when(beginn)} – ${when(ende)}${clean.ort ? `, ${clean.ort}` : ""}${aufbau ? `, Aufbau ab ${when(aufbau)}` : ""}` };
  },
  async execute(a, { supabase }) {
    const { data, error } = await supabase.rpc("save_order", {
      p_id: null,
      p: { title: a.titel, starts_at: a.beginn, ends_at: a.ende, location: a.ort, setup_from: a.aufbau_ab ?? "", teardown_until: a.abbau_bis ?? "", description: a.beschreibung, requirements: a.technische_anforderungen, priority: "mittel" },
    });
    if (error) return { ok: false, error: error.message };
    const { data: o } = await supabase.from("orders").select("order_number").eq("id", data as string).maybeSingle();
    return { ok: true, message: `Auftrag ${o?.order_number ?? ""} angelegt und in den Kalender eingetragen.`, link: `/auftraege/${data as string}` };
  },
};

const geraetReservieren: WriteTool = {
  kind: "write",
  permission: "orders.edit",
  decl: {
    name: "geraet_fuer_auftrag_reservieren",
    description: "Schlägt vor, ein Gerät für einen Auftrag zu reservieren (Zeitraum: Aufbau bis Abbau). Erst nach Bestätigung.",
    parameters: {
      type: "object",
      properties: { auftragsnummer: { type: "string" }, inventarnummer: { type: "string" }, menge: { type: "integer" } },
      required: ["auftragsnummer", "inventarnummer"],
    },
  },
  async prepare(args, { supabase }) {
    const o = await orderByNumber(supabase, args.auftragsnummer);
    if (!o) return { ok: false, error: "Auftrag nicht gefunden" };
    const i = await itemByNumber(supabase, args.inventarnummer);
    if (!i) return { ok: false, error: "Gerät nicht gefunden" };
    const menge = Number.isInteger(args.menge) && (args.menge as number) > 0 ? (args.menge as number) : 1;
    return { ok: true, args: { order_id: o.id, item_id: i.id, menge }, summary: `„${i.name}“ (${i.inventory_number}${menge > 1 ? `, ${menge} Stück` : ""}) für Auftrag ${o.order_number} „${o.title}“ reservieren` };
  },
  async execute(a, { supabase }) {
    const { error } = await supabase.rpc("reserve_for_order", { p_order: a.order_id, p_item: a.item_id, p_quantity: a.menge });
    if (error) return { ok: false, error: error.message };
    return { ok: true, message: "Gerät reserviert.", link: `/auftraege/${a.order_id}` };
  },
};

const terminAnlegen: WriteTool = {
  kind: "write",
  permission: "calendar.edit",
  decl: {
    name: "termin_anlegen",
    description: "Schlägt vor, einen Termin in einem der drei Kalender anzulegen. Erst nach Bestätigung.",
    parameters: {
      type: "object",
      properties: {
        kalender: { type: "string", enum: CALENDARS.map((c) => c.key), description: "ak = AK-Technik, veranstaltungen, schuljahr" },
        titel: { type: "string" },
        beginn: { type: "string", description: "Deutsche Zeit, JJJJ-MM-TTTHH:MM" },
        ende: { type: "string", description: "Deutsche Zeit, JJJJ-MM-TTTHH:MM" },
        ort: { type: "string" },
        art: { type: "string", enum: ["besprechung", "probe", "wartung", "inventur", "schulveranstaltung", "eigener"] },
      },
      required: ["kalender", "titel", "beginn", "ende"],
    },
  },
  async prepare(args) {
    const kal = CALENDARS.find((c) => c.key === str(args.kalender));
    const titel = str(args.titel, 120);
    const beginn = localToIso(args.beginn);
    const ende = localToIso(args.ende);
    if (!kal) return { ok: false, error: "Unbekannter Kalender" };
    if (!titel) return { ok: false, error: "Titel fehlt" };
    if (!beginn || !ende || ende < beginn) return { ok: false, error: "Ungültige Zeiten" };
    const art = ["besprechung", "probe", "wartung", "inventur", "schulveranstaltung", "eigener"].includes(str(args.art)) ? str(args.art) : "eigener";
    return { ok: true, args: { kalender: kal.key, titel, beginn, ende, ort: str(args.ort, 120), art }, summary: `Termin „${titel}“ im ${kal.name}: ${when(beginn)} – ${when(ende).slice(-5)}${str(args.ort) ? `, ${str(args.ort, 120)}` : ""}` };
  },
  async execute(a, { supabase }) {
    const { data, error } = await supabase.rpc("save_event", {
      p_id: null,
      p: { calendar_key: a.kalender, title: a.titel, kind: a.art, starts_at: a.beginn, ends_at: a.ende, location: a.ort, all_day: false, description: "" },
      p_attendees: [],
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true, message: "Termin eingetragen.", link: `/kalender/${data as string}` };
  },
};

const checklistenpunkt: WriteTool = {
  kind: "write",
  permission: "ai.use",
  decl: {
    name: "checklistenpunkt_hinzufuegen",
    description: "Schlägt vor, einen oder mehrere Punkte zur Checkliste eines Auftrags hinzuzufügen. Erst nach Bestätigung.",
    parameters: {
      type: "object",
      properties: { auftragsnummer: { type: "string" }, punkte: { type: "array", items: { type: "string" } } },
      required: ["auftragsnummer", "punkte"],
    },
  },
  async prepare(args, { supabase }) {
    const o = await orderByNumber(supabase, args.auftragsnummer);
    if (!o) return { ok: false, error: "Auftrag nicht gefunden" };
    const punkte = (Array.isArray(args.punkte) ? args.punkte : []).map((p) => str(p, 200)).filter(Boolean).slice(0, 20);
    if (!punkte.length) return { ok: false, error: "Keine Punkte" };
    return { ok: true, args: { order_id: o.id, punkte }, summary: `${punkte.length} Checklistenpunkt(e) zu ${o.order_number} „${o.title}“ hinzufügen: ${punkte.join("; ")}` };
  },
  async execute(a, { supabase }) {
    for (const p of a.punkte as string[]) {
      const { error } = await supabase.rpc("checklist_add", { p_order: a.order_id, p_text: p });
      if (error) return { ok: false, error: error.message };
    }
    return { ok: true, message: "Checkliste ergänzt.", link: `/auftraege/${a.order_id}` };
  },
};

const zustandAendern: WriteTool = {
  kind: "write",
  permission: "inventory.edit",
  decl: {
    name: "geraet_zustand_aendern",
    description: "Schlägt vor, den Zustand eines Geräts zu ändern (z. B. defekt melden). Erst nach Bestätigung.",
    parameters: {
      type: "object",
      properties: { inventarnummer: { type: "string" }, zustand: { type: "string", enum: CONDITIONS.map((c) => c.key) }, notiz: { type: "string" } },
      required: ["inventarnummer", "zustand"],
    },
  },
  async prepare(args, { supabase }) {
    const i = await itemByNumber(supabase, args.inventarnummer);
    if (!i) return { ok: false, error: "Gerät nicht gefunden" };
    const z = str(args.zustand, 20);
    if (!isCondition(z)) return { ok: false, error: "Ungültiger Zustand" };
    return { ok: true, args: { item_id: i.id, zustand: z, notiz: str(args.notiz, 300) }, summary: `Zustand von „${i.name}“ (${i.inventory_number}): ${conditionLabel(i.condition)} → ${conditionLabel(z)}${str(args.notiz) ? ` (${str(args.notiz, 300)})` : ""}` };
  },
  async execute(a, { supabase }) {
    const { error } = await supabase.rpc("set_item_condition", { p_id: a.item_id, p_condition: a.zustand, p_note: a.notiz });
    if (error) return { ok: false, error: error.message };
    return { ok: true, message: "Zustand geändert.", link: `/inventar/${a.item_id}` };
  },
};


const aufgabenAuflisten: ReadTool = {
  kind: "read",
  permission: "tasks.view",
  decl: {
    name: "aufgaben_auflisten",
    description: "Listet offene Aufgaben (Standard: die des Benutzers). Auch überfällige oder für Freiwillige offene Aufgaben.",
    parameters: {
      type: "object",
      properties: {
        auswahl: { type: "string", enum: ["meine", "alle", "freiwillig", "ueberfaellig"], description: "Standard: meine" },
      },
    },
  },
  async run(args, { supabase, user }) {
    const { data, error } = await supabase.from("tasks")
      .select("task_number, title, status, priority, due_at, progress, open_for_volunteers, responsible_id, task_assignees(user_id)")
      .not("status", "in", `(${TASK_DONE.join(",")})`).order("due_at", { ascending: true, nullsFirst: false }).limit(100);
    if (error) return { fehler: error.message };
    const now = new Date().toISOString();
    const auswahl = str(args.auswahl) || "meine";
    let rows = data ?? [];
    const mine = (t: (typeof rows)[number]) => t.responsible_id === user.id || (t.task_assignees as { user_id: string }[]).some((a) => a.user_id === user.id);
    if (auswahl === "meine") rows = rows.filter(mine);
    if (auswahl === "freiwillig") rows = rows.filter((t) => t.open_for_volunteers && !mine(t));
    if (auswahl === "ueberfaellig") rows = rows.filter((t) => t.due_at && t.due_at < now);
    return {
      anzahl: rows.length,
      aufgaben: rows.slice(0, 30).map((t) => ({ nummer: t.task_number, titel: t.title, status: taskStatusLabel(t.status), prioritaet: t.priority, frist: t.due_at ? when(t.due_at) : null, fortschritt: `${t.progress} %`, ueberfaellig: Boolean(t.due_at && t.due_at < now) })),
    };
  },
};

const aufgabeAnlegen: WriteTool = {
  kind: "write",
  permission: "tasks.manage",
  decl: {
    name: "aufgabe_anlegen",
    description: "Schlägt vor, eine Aufgabe anzulegen (optional zu einem Auftrag, optional für Freiwillige offen). Erst nach Bestätigung.",
    parameters: {
      type: "object",
      properties: {
        titel: { type: "string" },
        beschreibung: { type: "string" },
        frist: { type: "string", description: "Optional, deutsche Zeit JJJJ-MM-TTTHH:MM" },
        prioritaet: { type: "string", enum: PRIORITIES.map((p) => p.key) },
        auftragsnummer: { type: "string", description: "Optional, z. B. A-00012" },
        fuer_freiwillige: { type: "boolean" },
      },
      required: ["titel"],
    },
  },
  async prepare(args, { supabase }) {
    const titel = str(args.titel, 120);
    if (titel.length < 2) return { ok: false, error: "Titel fehlt" };
    const frist = str(args.frist) ? localToIso(args.frist) : "";
    if (frist === null) return { ok: false, error: "Ungültige Frist" };
    const prio = PRIORITIES.some((p) => p.key === str(args.prioritaet)) ? str(args.prioritaet) : "mittel";
    let order: { id: string; order_number: string; title: string } | null = null;
    if (str(args.auftragsnummer)) {
      order = await orderByNumber(supabase, args.auftragsnummer);
      if (!order) return { ok: false, error: "Auftrag nicht gefunden" };
    }
    const frei = args.fuer_freiwillige === true;
    return {
      ok: true,
      args: { titel, beschreibung: str(args.beschreibung, 2000), frist, prio, order_id: order?.id ?? "", frei },
      summary: `Aufgabe „${titel}“${frist ? `, Frist ${when(frist)}` : ""}${order ? `, zu ${order.order_number} ${order.title}` : ""}${frei ? ", offen für Freiwillige" : ""}`,
    };
  },
  async execute(a, { supabase }) {
    const { data, error } = await supabase.rpc("save_task", {
      p_id: null,
      p: { title: a.titel, description: a.beschreibung, type_id: "", priority: a.prio, due_at: a.frist, order_id: a.order_id, team_id: "", responsible_id: "", open_for_volunteers: a.frei, max_volunteers: "", needs_approval: false, recurrence: "keine" },
      p_assignees: [],
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true, message: "Aufgabe angelegt.", link: `/aufgaben/${data as string}` };
  },
};

export const TOOLS: Tool[] = [inventarSuchen, inventarUebersicht, geraetVerfuegbarkeit, auftraegeAuflisten, auftragDetails, termineAuflisten, auftragAnlegen, geraetReservieren, terminAnlegen, checklistenpunkt, zustandAendern, aufgabenAuflisten, aufgabeAnlegen];

/** Nur Werkzeuge, die der Benutzer überhaupt nutzen darf, werden der KI angeboten. */
export function toolsFor(user: CurrentUser): Tool[] {
  return TOOLS.filter((t) => !t.permission || can(user, t.permission));
}

export function findTool(name: string): Tool | undefined {
  return TOOLS.find((t) => t.decl.name === name) ?? COMMAND_TOOLS.find((t) => t.decl.name === name);
}

/** Systemanweisung für AK Info. */
export function systemPrompt(opts: { name: string; user: CurrentUser; instructions: string; now: Date }): string {
  const nowLocal = isoToBerlinLocal(opts.now.toISOString());
  const weekday = new Intl.DateTimeFormat("de-DE", { weekday: "long", timeZone: "Europe/Berlin" }).format(opts.now);
  return [
    `Du bist „${opts.name}“, der KI-Assistent des AK Technik Centers – der Verwaltungsplattform des schulischen Arbeitskreises Technik (Ton-, Licht- und Veranstaltungstechnik).`,
    `Antworte immer auf Deutsch, freundlich, kurz und klar. Du sprichst mit ${opts.user.profile.first_name || "einem Mitglied"} (Rolle: ${opts.user.role?.name ?? "Mitglied"}).`,
    `Jetzt ist ${weekday}, ${nowLocal.replace("T", " ")} Uhr (deutsche Zeit). Zeiten gibst du in Werkzeugen immer als deutsche Zeit im Format JJJJ-MM-TTTHH:MM an.`,
    "Nutze die Werkzeuge, um echte Daten nachzuschlagen. Erfinde niemals Geräte, Aufträge, Termine, Zahlen oder Personen. Wenn ein Werkzeug nichts findet oder einen Fehler meldet, sage das ehrlich.",
    "Ändernde Werkzeuge führen nichts sofort aus: Sie erzeugen einen Vorschlag, den der Benutzer per Knopf bestätigen muss. Sage danach, dass der Vorschlag zur Bestätigung bereitliegt – behaupte nie, etwas sei schon erledigt.",
    "Fehlen Angaben für eine Aktion (z. B. Uhrzeit oder Ort), frage kurz nach, statt zu raten.",
    "Löschen, Rechte ändern, Benutzer verwalten und Ausweise sind für dich nicht möglich – verweise dafür auf die entsprechenden Seiten.",
    opts.instructions ? `Zusätzliche Anweisungen des Owners:\n${opts.instructions}` : "",
  ].filter(Boolean).join("\n");
}
