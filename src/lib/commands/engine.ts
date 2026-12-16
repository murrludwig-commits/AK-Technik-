import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { can, type CurrentUser } from "@/lib/auth";
import { CALENDARS } from "@/lib/calendar";
import { conditionLabel } from "@/lib/inventory";
import { statusLabel } from "@/lib/orders";
import { taskStatusLabel, TASK_DONE } from "@/lib/tasks";
import { addDays, berlinDay, berlinLocalToIso } from "@/lib/time";
import type { Tool } from "@/lib/ai/tools";
import { templateNameFrom } from "@/lib/templates";
import { detectIntent, extractFacts, factsFromMessages, findRange, matchScore, mergeFacts, parseCreate, parseReminder, type Facts, type Range, type SoundAction } from "./parse";

/**
 * Befehlsmodus von AK Info: führt erkannte Befehle mit den Rechten der Person aus.
 * Lesen sofort, Ändern nur als Vorschlag (Bestätigung im Chat), Sound im Browser.
 */

export interface CommandResult {
  text: string;
  proposal?: { tool: string; args: Record<string, unknown>; summary: string };
  sound?: SoundAction;
}

interface Ctx {
  supabase: SupabaseClient;
  user: CurrentUser;
  now: Date;
  /** Frühere Nachrichten dieses Chats (älteste zuerst, seit dem letzten Vorschlag) – das „Gedächtnis“ */
  history?: string[];
}

const dtFmt = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const longFmt = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const when = (iso: string) => dtFmt.format(new Date(iso));
const bullet = (lines: string[]) => lines.map((l) => `• ${l}`).join("\n");
const noRight = (what: string) => ({ text: `Dafür fehlt dir das Recht (${what}). Frag einen Administrator.` });

export const EXAMPLES = [
  "„Lege einen Auftrag Frühlingskonzert am 20.3. um 18 Uhr in der Aula an, wir brauchen 4 Mikrofone und das Mischpult, dabei sind Mia und Max“",
  "„Lege einen Auftrag aus Vorlage Schulkonzert am 20.3. an, dabei sind Mia und Max“",
  "„Trag ein Treffen für alle am Donnerstag um 14 Uhr im Musiksaal ein“",
  "„Welche Termine haben wir nächste Woche?“",
  "„Welche Geräte sind defekt?“ · „Sind noch Mikrofone frei?“ · „Wo ist das Mischpult?“",
  "„Erinnere mich morgen um 8 an die Kabel“ · „Zeig meine Erinnerungen“",
  "„Was steht in der Anleitung zum Mischpult über Phantomspeisung?“",
  "„Spiel den Gong“ · „Stopp“ · „Starte die Uhr“ · „Tor links“",
];

function help(user: CurrentUser): string {
  const lines = [
    can(user, "orders.create") || can(user, "calendar.edit") ? "Aufträge und Treffen anlegen – mit Datum, Uhrzeit, Ort, benötigten Geräten und Personen. Alle Genannten werden benachrichtigt, Erinnerungen laufen automatisch." : null,
    can(user, "orders.create") && can(user, "templates.use") ? "Aufträge aus einer Vorlage anlegen („aus Vorlage …“) – Checkliste, Geräte und Zeiten kommen aus der Vorlage" : null,
    can(user, "orders.create") || can(user, "calendar.edit") ? "Angaben nach und nach sammeln: schreib z. B. erst „um 18 Uhr“, dann „Ort Aula“, dann „Name Frühlingskonzert“ und zum Schluss „Leg das an“ – ich merke mir alles in diesem Chat." : null,
    "Termine, Aufträge, Aufgaben und Erinnerungen anzeigen (heute, morgen, diese/nächste Woche …)",
    can(user, "inventory.view") ? "Geräte suchen, freie Geräte prüfen, defekte Geräte auflisten" : null,
    "Erinnerungen anlegen („erinnere mich …“)",
    "Stellen in Anleitungen und Aufträgen heraussuchen",
    can(user, "sound.control") ? "Das Signalpult fernsteuern (Sounds abspielen, Stopp, Uhr, Tore)" : null,
  ].filter(Boolean) as string[];
  return `Ich arbeite gerade im Befehlsmodus (ohne KI). Ich kann:\n${bullet(lines)}\n\nBeispiele:\n${bullet(EXAMPLES)}`;
}

/**
 * Lagebild für die Geräte-KI: dieselben Abfragen wie die festen Befehle – also nur Daten,
 * die die Person sehen darf. Dazu Fundstellen in Anleitungen/Aufträgen zur Frage.
 */
export async function appContext(question: string, ctx: Ctx): Promise<string> {
  const today = berlinDay(ctx.now);
  const range = findRange("", today);
  const parts: [string, Promise<CommandResult>][] = [
    ["Termine (nächste 14 Tage)", listEvents(range, ctx)],
    ["Aufträge (nächste 14 Tage)", listOrders(range, ctx)],
    ["Meine offenen Aufgaben", listTasks(ctx)],
    ["Meine Erinnerungen", listReminders(ctx)],
  ];
  if (can(ctx.user, "inventory.view")) parts.push(["Defekte, vermisste oder reparaturbedürftige Geräte", listBroken(ctx)]);
  const q = question.replace(/[^\p{L}\p{N}\s-]/gu, " ").trim();
  if (q.length >= 3) parts.push(["Fundstellen in Anleitungen und Aufträgen zur Frage", search(q.slice(0, 120), ctx)]);
  const out: string[] = [];
  for (const [title, p] of parts) {
    try {
      const r = await p;
      if (r.text && !/nichts gefunden/.test(r.text)) out.push(`## ${title}\n${r.text.slice(0, 2500)}`);
    } catch { /* Bereich ohne Recht oder Fehler: weglassen */ }
  }
  return out.join("\n\n");
}

export async function runCommand(text: string, ctx: Ctx): Promise<CommandResult> {
  const today = berlinDay(ctx.now);
  const intent = detectIntent(text, today);
  switch (intent.kind) {
    case "hilfe": return { text: help(ctx.user) };
    case "termine": return listEvents(intent.range, ctx);
    case "auftraege": return listOrders(intent.range, ctx);
    case "defekt": return listBroken(ctx);
    case "geraet_suchen": return findItems(intent.query, ctx);
    case "verfuegbar": return available(intent.query, intent.range, ctx);
    case "aufgaben": return listTasks(ctx);
    case "erinnerungen": return listReminders(ctx);
    case "erinnern": return proposeReminder(intent.text, today, ctx);
    case "suchen": return search(intent.query, ctx);
    case "anlegen": return proposeCreate(intent.text, today, ctx);
    case "angaben": return noteFacts(intent.text, today, ctx);
    case "sound":
      if (!can(ctx.user, "sound.control")) return noRight("sound.control");
      return { text: "", sound: intent.action };
    default:
      return { text: `Das habe ich leider nicht verstanden. Im Befehlsmodus kenne ich nur feste Befehle, zum Beispiel:\n${bullet(EXAMPLES.slice(0, 4))}\n\nSchreib „Hilfe“ für alle Befehle.` };
  }
}

// ---------------------------------------------------------------- Übersichten

function rangeIso(r: Range): [string, string] {
  return [berlinLocalToIso(`${r.from}T00:00`)!, berlinLocalToIso(`${addDays(r.to, 1)}T00:00`)!];
}

async function listEvents(r: Range, { supabase, user }: Ctx): Promise<CommandResult> {
  if (!can(user, "calendar.view")) return noRight("calendar.view");
  const [from, to] = rangeIso(r);
  const { data, error } = await supabase.from("events").select("title, calendar_key, starts_at, all_day, location, cancelled")
    .lt("starts_at", to).gte("ends_at", from).eq("cancelled", false).order("starts_at").limit(30);
  if (error) return { text: `Fehler: ${error.message}` };
  if (!data?.length) return { text: `Keine Termine ${r.label}.` };
  const cal = new Map<string, string>(CALENDARS.map((c) => [c.key, c.name]));
  return { text: `Termine ${r.label}:\n${bullet(data.map((e) => `${e.all_day ? when(e.starts_at).slice(0, 10) + " (ganztägig)" : when(e.starts_at)} – ${e.title}${e.location ? `, ${e.location}` : ""} (${cal.get(e.calendar_key) ?? ""})`))}` };
}

async function listOrders(r: Range, { supabase, user }: Ctx): Promise<CommandResult> {
  if (!can(user, "orders.view") && !can(user, "orders.edit")) return noRight("orders.view");
  const [from, to] = rangeIso(r);
  const { data, error } = await supabase.from("orders").select("order_number, title, status, starts_at, location")
    .lt("starts_at", to).gte("ends_at", from).not("status", "in", "(abgebrochen)").order("starts_at").limit(30);
  if (error) return { text: `Fehler: ${error.message}` };
  if (!data?.length) return { text: `Keine Aufträge ${r.label}.` };
  return { text: `Aufträge ${r.label}:\n${bullet(data.map((o) => `${when(o.starts_at)} – ${o.order_number} ${o.title}${o.location ? `, ${o.location}` : ""} (${statusLabel(o.status)})`))}` };
}

async function listBroken({ supabase, user }: Ctx): Promise<CommandResult> {
  if (!can(user, "inventory.view")) return noRight("inventory.view");
  const { data, error } = await supabase.from("items").select("name, inventory_number, condition").is("archived_at", null)
    .in("condition", ["defekt", "beschaedigt", "in_reparatur", "vermisst"]).order("condition").order("name").limit(40);
  if (error) return { text: `Fehler: ${error.message}` };
  if (!data?.length) return { text: "Gute Nachricht: Kein Gerät ist als defekt, beschädigt, in Reparatur oder vermisst eingetragen." };
  return { text: `${data.length} ${data.length === 1 ? "Gerät braucht" : "Geräte brauchen"} Aufmerksamkeit:\n${bullet(data.map((i) => `${i.name} (${i.inventory_number}) – ${conditionLabel(i.condition)}`))}` };
}

interface ItemRow { id: string; name: string; inventory_number: string; quantity: number; condition: string; location_id: string | null }

async function matchItems(query: string, supabase: SupabaseClient): Promise<ItemRow[]> {
  const { data } = await supabase.from("items").select("id, name, inventory_number, quantity, condition, location_id").is("archived_at", null).limit(2000);
  const rows = (data ?? []) as ItemRow[];
  const scored = rows.map((r) => ({ r, s: Math.max(matchScore(query, r.name), r.inventory_number.toLowerCase() === query.toLowerCase() ? 1 : 0) })).filter((x) => x.s >= 0.99);
  return scored.map((x) => x.r);
}

async function findItems(query: string, { supabase, user }: Ctx): Promise<CommandResult> {
  if (!can(user, "inventory.view")) return noRight("inventory.view");
  const items = await matchItems(query, supabase);
  if (!items.length) return { text: `Ich finde kein Gerät zu „${query}“ im Inventar.` };
  const { data: locs } = await supabase.from("locations").select("id, name, parent_id");
  const byId = new Map((locs ?? []).map((l) => [l.id, l]));
  const path = (id: string | null) => { const out: string[] = []; let cur = id ? byId.get(id) : undefined; while (cur && out.length < 5) { out.unshift(cur.name); cur = cur.parent_id ? byId.get(cur.parent_id) : undefined; } return out.join(" › "); };
  return { text: bullet(items.slice(0, 15).map((i) => `${i.name} (${i.inventory_number}) – ${path(i.location_id) || "kein Lagerort"}, ${i.quantity} Stück, ${conditionLabel(i.condition)}`)) };
}

async function available(query: string, range: Range | null, { supabase, user, now }: Ctx): Promise<CommandResult> {
  if (!can(user, "inventory.view")) return noRight("inventory.view");
  const items = await matchItems(query, supabase);
  if (!items.length) return { text: `Ich finde kein Gerät zu „${query}“ im Inventar.` };
  const [from, to] = range ? rangeIso(range) : [now.toISOString(), new Date(now.getTime() + 3600_000).toISOString()];
  const ids = items.map((i) => i.id);
  const [{ data: res }, { data: loans }] = await Promise.all([
    supabase.from("reservations").select("item_id, quantity").in("item_id", ids).is("cancelled_at", null).filter("period", "ov", `[${from},${to})`),
    supabase.from("loans").select("item_id, quantity").in("item_id", ids).is("returned_at", null),
  ]);
  const used = new Map<string, number>();
  for (const r of [...(res ?? []), ...(loans ?? [])]) used.set(r.item_id, (used.get(r.item_id) ?? 0) + r.quantity);
  const usable = (i: ItemRow) => !["defekt", "in_reparatur", "vermisst", "ausgemustert"].includes(i.condition);
  return { text: `Verfügbar ${range ? range.label : "jetzt"}:\n${bullet(items.slice(0, 15).map((i) => `${i.name}: ${usable(i) ? Math.max(i.quantity - (used.get(i.id) ?? 0), 0) : 0} von ${i.quantity} frei${usable(i) ? "" : ` (${conditionLabel(i.condition)})`}`))}` };
}

async function listTasks({ supabase, user }: Ctx): Promise<CommandResult> {
  if (!can(user, "tasks.view") && !can(user, "tasks.manage")) return noRight("tasks.view");
  const { data, error } = await supabase.from("tasks").select("title, status, due_at, responsible_id, task_assignees!inner(user_id)")
    .eq("task_assignees.user_id", user.id).not("status", "in", `(${TASK_DONE.join(",")})`).order("due_at", { ascending: true, nullsFirst: false }).limit(20);
  if (error) return { text: `Fehler: ${error.message}` };
  if (!data?.length) return { text: "Dir sind gerade keine offenen Aufgaben zugewiesen." };
  return { text: `Deine offenen Aufgaben:\n${bullet(data.map((t) => `${t.title} – ${taskStatusLabel(t.status)}${t.due_at ? `, Frist ${when(t.due_at)}` : ""}`))}` };
}

async function listReminders({ supabase }: Ctx): Promise<CommandResult> {
  const { data, error } = await supabase.from("reminders").select("title, remind_at, audience").is("sent_at", null).order("remind_at").limit(15);
  if (error) return { text: `Fehler: ${error.message}` };
  if (!data?.length) return { text: "Es stehen keine Erinnerungen an. Alle Erinnerungen findest du unter „Erinnerungen“ im Menü." };
  const aud: Record<string, string> = { ich: "nur ich", team: "Team", alle: "alle" };
  return { text: `Nächste Erinnerungen:\n${bullet(data.map((r) => `${when(r.remind_at)} – ${r.title} (${aud[r.audience]})`))}` };
}

async function search(query: string, { supabase }: Ctx): Promise<CommandResult> {
  const { data, error } = await supabase.rpc("search_knowledge", { p_q: query });
  if (error) return { text: `Fehler: ${error.message}` };
  const rows = ((data ?? []) as { source: string; title: string; snippet: string; rank: number }[]).sort((a, b) => b.rank - a.rank).slice(0, 5);
  if (!rows.length) return { text: `Zu „${query}“ habe ich in Anleitungen und Aufträgen nichts gefunden.` };
  return { text: `Fundstellen zu „${query}“ (markiert mit « »):\n${rows.map((r) => `\n${r.source === "anleitung" ? "📄" : "🎫"} ${r.title}\n${r.snippet.replace(/\s+/g, " ").trim()}`).join("\n")}` };
}

// ---------------------------------------------------------------- Vorschläge

async function proposeReminder(text: string, today: string, { user }: Ctx): Promise<CommandResult> {
  const r = parseReminder(text, today);
  if (!r.date && !r.time) return { text: "Wann soll ich erinnern? Zum Beispiel: „Erinnere mich morgen um 8 an die Kabel“." };
  const date = r.date ?? today;
  const time = r.time ?? "08:00";
  const iso = berlinLocalToIso(`${date}T${time}`);
  if (!iso || Date.parse(iso) <= Date.now()) return { text: "Dieser Zeitpunkt liegt in der Vergangenheit. Bitte nenne einen späteren." };
  if (r.audience === "alle" && !(can(user, "messages.manage") || can(user, "orders.edit") || can(user, "calendar.edit"))) return noRight("Erinnerungen an alle");
  const who = { ich: "nur dich", team: "dich", alle: "alle Mitglieder" }[r.audience];
  return {
    text: "Soll ich diese Erinnerung anlegen?",
    proposal: { tool: "erinnerung_anlegen", args: { titel: r.title, zeitpunkt: iso, empfaenger: r.audience === "team" ? "ich" : r.audience }, summary: `Erinnerung „${r.title}“ am ${longFmt.format(new Date(iso))} Uhr an ${who}${r.time ? "" : " (Uhrzeit angenommen: 08:00)"}` },
  };
}

interface Member { id: string; name: string }

function kindLabel(kind: string, eventKind: string): string {
  if (kind === "auftrag") return "Auftrag";
  return ({ probe: "Probe", wartung: "Wartung", inventur: "Inventur" } as Record<string, string>)[eventKind] ?? "Termin";
}

function resolvePeople(textPart: string, members: Member[]): { found: Member[]; ambiguous: { word: string; options: Member[] }[]; unknown: string[] } {
  const found = new Map<string, Member>(); const ambiguous: { word: string; options: Member[] }[] = []; const unknown: string[] = [];
  const parts = textPart.split(/\s*(?:,|\bund\b|\bsowie\b|&)\s*/i).map((p) => p.replace(/^(?:mit|auch|noch)\s+/i, "").replace(/[.!?]$/, "").trim()).filter(Boolean);
  for (const part of parts) {
    const low = part.toLowerCase();
    if (/^(ich|mir|mich)$/.test(low)) continue;
    const full = members.filter((m) => m.name.toLowerCase() === low);
    const first = members.filter((m) => m.name.toLowerCase().split(" ")[0] === low.split(" ")[0] && (low.split(" ").length === 1 || m.name.toLowerCase().startsWith(low)));
    const hit = full.length ? full : first;
    if (hit.length === 1) found.set(hit[0].id, hit[0]);
    else if (hit.length > 1) ambiguous.push({ word: part, options: hit });
    else unknown.push(part);
  }
  return { found: [...found.values()], ambiguous, unknown };
}

async function proposeCreate(text: string, today: string, ctx: Ctx): Promise<CommandResult> {
  const tplName = templateNameFrom(text);
  if (tplName) return proposeFromTemplate(tplName, text, today, ctx);
  const { supabase, user } = ctx;
  // Gedächtnis: Angaben aus früheren Nachrichten dieses Chats, die aktuelle Nachricht hat Vorrang.
  const cur = parseCreate(text, today);
  const facts = collectFacts(text, today, ctx);
  const p = {
    ...cur,
    kind: facts.kind ?? cur.kind, eventKind: facts.eventKind ?? cur.eventKind, title: facts.title ?? cur.title,
    date: facts.date, start: facts.start, end: facts.end, location: facts.location, forAll: facts.forAll,
    needs: facts.needs, peopleText: facts.peopleText,
  };
  if (p.kind === "auftrag" && !can(user, "orders.create")) return noRight("orders.create");
  if (p.kind === "termin" && !can(user, "calendar.edit")) return noRight("calendar.edit");
  const missing: string[] = [];
  if (!p.title) missing.push("einen Namen (z. B. „Auftrag Frühlingskonzert …“ oder in Anführungszeichen)");
  if (!p.date) missing.push("ein Datum (z. B. „am 20.3.“ oder „nächsten Freitag“)");
  if (!p.start) missing.push("eine Uhrzeit (z. B. „um 18 Uhr“ oder „von 14 bis 16 Uhr“)");
  if (missing.length) {
    const known = factLines(facts);
    return { text: `Dafür brauche ich noch ${missing.join(", ")}. Schreib es einfach dazu – ich merke mir alles in diesem Chat.${known.length ? `\n\nBisher weiß ich:\n${bullet(known)}` : ""}` };
  }

  const startIso = berlinLocalToIso(`${p.date}T${p.start}`)!;
  let endIso = p.end ? berlinLocalToIso(`${p.date}T${p.end}`)! : null;
  const assumedEnd = !endIso;
  if (!endIso || endIso <= startIso) endIso = new Date(Date.parse(startIso) + (p.kind === "auftrag" ? 2 : 1) * 3600_000).toISOString();
  if (Date.parse(startIso) < Date.now()) return { text: `Der ${longFmt.format(new Date(startIso))} Uhr liegt in der Vergangenheit. Bitte nenne ein späteres Datum.` };

  const { data: memberRows } = await supabase.rpc("active_members");
  const members = (memberRows ?? []) as Member[];
  const people = p.peopleText ? resolvePeople(p.peopleText, members) : { found: [], ambiguous: [], unknown: [] };
  if (people.ambiguous.length) {
    const a = people.ambiguous[0];
    return { text: `Wen meinst du mit „${a.word}“? ${a.options.map((o) => o.name).join(" oder ")}? Bitte schreib den Satz mit dem vollen Namen noch einmal.` };
  }

  const items: { item_id: string; name: string; menge: number }[] = [];
  const notFound: string[] = [];
  if (p.needs.length) {
    if (p.kind === "termin") {
      notFound.push(...p.needs.map((n) => n.name));
    } else {
      for (const n of p.needs) {
        const hits = await matchItems(n.name, supabase);
        const usable = hits.filter((h) => !["defekt", "in_reparatur", "vermisst", "ausgemustert"].includes(h.condition));
        const pick = usable.sort((a, b) => b.quantity - a.quantity)[0];
        if (pick) items.push({ item_id: pick.id, name: pick.name, menge: Math.min(n.qty, pick.quantity) });
        else notFound.push(n.name);
      }
    }
  }

  const lines = [
    kindLabel(p.kind, p.eventKind) === p.title ? `${p.title}` : `${kindLabel(p.kind, p.eventKind)} „${p.title}“`,
    `${longFmt.format(new Date(startIso))} bis ${new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }).format(new Date(endIso))} Uhr${assumedEnd ? ` (Ende angenommen: ${p.kind === "auftrag" ? "2" : "1"} Std.)` : ""}`,
    p.location ? `Ort: ${p.location}` : "Ort: nicht angegeben",
    people.found.length ? `Dabei: ${people.found.map((m) => m.name).join(", ")}` : p.forAll ? "Für alle Mitglieder" : "Noch niemand eingeteilt",
    items.length ? `Geräte reservieren: ${items.map((i) => `${i.menge}× ${i.name}`).join(", ")}` : null,
    notFound.length ? `Nicht im Inventar gefunden: ${notFound.join(", ")}${p.kind === "termin" ? " (Geräte nur bei Aufträgen)" : ""}` : null,
    people.unknown.length ? `Unbekannte Personen (werden übergangen): ${people.unknown.join(", ")}` : null,
    `Danach: Kalendereintrag, Nachricht an ${people.found.length ? "die Genannten" : p.forAll ? "alle" : "die Beteiligten"}, Erinnerungen 1 Woche, 1 Tag und 1 Stunde vorher.`,
  ].filter(Boolean) as string[];

  return {
    text: "Ich habe Folgendes verstanden. Soll ich es so anlegen?",
    proposal: {
      tool: "veranstaltung_anlegen",
      summary: lines.join("\n"),
      args: {
        art: p.kind, termin_art: p.eventKind, titel: p.title, beginn: startIso, ende: endIso, ort: p.location ?? "",
        personen: people.found.map((m) => m.id), geraete: items, fuer_alle: p.forAll,
      },
    },
  };
}

// ---------------- Gedächtnis: Angaben sammeln ----------------

function collectFacts(text: string, today: string, ctx: Ctx): Facts {
  return mergeFacts(factsFromMessages(ctx.history ?? [], today), extractFacts(text, today));
}

const dayFmt = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });

function factLines(f: Facts): string[] {
  return [
    f.kind ? `Art: ${f.kind === "auftrag" ? "Auftrag" : "Termin"}` : null,
    f.title ? `Name: ${f.title}` : null,
    f.date ? `Datum: ${dayFmt.format(new Date(`${f.date}T12:00:00Z`))}` : null,
    f.start ? `Uhrzeit: ${f.start}${f.end ? ` bis ${f.end}` : ""} Uhr` : null,
    f.location ? `Ort: ${f.location}` : null,
    f.needs.length ? `Geräte: ${f.needs.map((n) => `${n.qty}× ${n.name}`).join(", ")}` : null,
    f.peopleText ? `Personen: ${f.peopleText}` : f.forAll ? "Für alle Mitglieder" : null,
  ].filter(Boolean) as string[];
}

/** Eine Nachricht nur mit Angaben („um 18 Uhr“, „Ort: Aula“): merken und zeigen, was noch fehlt. */
function noteFacts(text: string, today: string, ctx: Ctx): CommandResult {
  const f = collectFacts(text, today, ctx);
  const missing = [!f.title && "Name", !f.date && "Datum", !f.start && "Uhrzeit"].filter(Boolean) as string[];
  const next = missing.length
    ? `Für einen Auftrag oder Termin fehlt noch: ${missing.join(", ")}.`
    : `Alles Nötige ist da. Schreib „Leg das an“ (oder „Erstelle einen Auftrag aus den Infos“), dann zeige ich dir den Vorschlag zum Bestätigen.`;
  return { text: `Notiert. Bisher weiß ich:\n${bullet(factLines(f))}\n\n${next}` };
}

interface TemplateHit { id: string; title: string; start_time: string | null; location: string | null }

/** „Lege einen Auftrag aus Vorlage Schulkonzert am 20.3. an“ – nutzt eine freigegebene Auftragsvorlage. */
async function proposeFromTemplate(name: string, text: string, today: string, { supabase, user }: Ctx): Promise<CommandResult> {
  if (!can(user, "orders.create")) return noRight("orders.create");
  if (!can(user, "templates.use")) return noRight("templates.use");
  const { data } = await supabase.rpc("find_order_templates", { p_q: name });
  const hits = (data ?? []) as TemplateHit[];
  if (!hits.length) return { text: `Ich habe keine freigegebene Auftragsvorlage „${name}“ gefunden. Unter Vorlagen siehst du alle, die es gibt.` };
  const exact = hits.filter((h) => h.title.toLowerCase() === name.toLowerCase());
  if (!exact.length && hits.length > 1) return { text: `Welche Vorlage meinst du? ${hits.map((h) => `„${h.title}“`).join(", ")}. Bitte schreib den Satz mit dem genauen Namen noch einmal.` };
  const tpl = exact[0] ?? hits[0];

  const p = parseCreate(text, today);
  const start = p.start ?? tpl.start_time;
  const missing: string[] = [];
  if (!p.date) missing.push("ein Datum (z. B. „am 20.3.“ oder „nächsten Freitag“)");
  if (!start) missing.push("eine Uhrzeit (die Vorlage hat keine, z. B. „um 18 Uhr“)");
  if (missing.length) return { text: `Für die Vorlage „${tpl.title}“ brauche ich noch ${missing.join(" und ")}. Bitte schreib den ganzen Satz noch einmal.` };
  const startIso = berlinLocalToIso(`${p.date}T${start}`)!;
  if (Date.parse(startIso) < Date.now()) return { text: `Der ${longFmt.format(new Date(startIso))} Uhr liegt in der Vergangenheit. Bitte nenne ein späteres Datum.` };

  const { data: memberRows } = await supabase.rpc("active_members");
  const members = (memberRows ?? []) as Member[];
  const people = p.peopleText ? resolvePeople(p.peopleText, members) : { found: [], ambiguous: [], unknown: [] };
  if (people.ambiguous.length) {
    const a = people.ambiguous[0];
    return { text: `Wen meinst du mit „${a.word}“? ${a.options.map((o) => o.name).join(" oder ")}? Bitte schreib den Satz mit dem vollen Namen noch einmal.` };
  }
  const ort = p.location ?? "";
  const lines = [
    `Auftrag „${tpl.title}“ aus der Vorlage`,
    `${longFmt.format(new Date(startIso))} Uhr${p.start ? "" : " (Uhrzeit aus der Vorlage)"}`,
    `Ort: ${ort || tpl.location || "aus der Vorlage (keiner angegeben)"}`,
    "Aus der Vorlage: Dauer, Auf- und Abbau, Beschreibung, Checkliste und Geräte (belegte Geräte werden gemeldet)",
    people.found.length ? `Dabei: ${people.found.map((m) => m.name).join(", ")}` : "Noch niemand eingeteilt",
    people.unknown.length ? `Unbekannte Personen (werden übergangen): ${people.unknown.join(", ")}` : null,
    `Danach: Kalendereintrag, Nachricht an ${people.found.length ? "die Genannten" : "die Beteiligten"}, Erinnerungen 1 Woche, 1 Tag und 1 Stunde vorher.`,
  ].filter(Boolean) as string[];
  return {
    text: "Ich habe Folgendes verstanden. Soll ich den Auftrag so anlegen?",
    proposal: {
      tool: "auftrag_aus_vorlage",
      summary: lines.join("\n"),
      args: { vorlage_id: tpl.id, vorlage: tpl.title, datum: p.date, uhrzeit: p.start ?? "", ort, personen: people.found.map((m) => m.id) },
    },
  };
}

// ---------------------------------------------------------------- Ausführende Werkzeuge (nach Bestätigung)

const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/.test(v);

export const COMMAND_TOOLS: Tool[] = [
  {
    kind: "write",
    permission: "ai.use",
    decl: { name: "veranstaltung_anlegen", description: "Befehlsmodus: Auftrag oder Termin mit Personen und Geräten anlegen.", parameters: { type: "object", properties: {} } },
    async prepare() { return { ok: false, error: "Nur im Befehlsmodus." }; },
    async execute(a, { supabase, user }) {
      const art = a.art === "termin" ? "termin" : "auftrag";
      if (art === "auftrag" && !can(user, "orders.create")) return { ok: false, error: "Dafür fehlt dir das Recht orders.create." };
      if (art === "termin" && !can(user, "calendar.edit")) return { ok: false, error: "Dafür fehlt dir das Recht calendar.edit." };
      const personen = (Array.isArray(a.personen) ? a.personen : []).filter(isUuid);
      const geraete = (Array.isArray(a.geraete) ? a.geraete : []) as { item_id: string; menge: number; name: string }[];
      const titel = String(a.titel ?? "").slice(0, 120);
      const ort = String(a.ort ?? "").slice(0, 120);
      const beginn = String(a.beginn), ende = String(a.ende);
      const notes: string[] = [];
      let link = "";
      let chatRef: { kind: string; ref: string | null } | null = null;

      if (art === "auftrag") {
        const { data: id, error } = await supabase.rpc("save_order", { p_id: null, p: { title: titel, starts_at: beginn, ends_at: ende, location: ort, description: "Angelegt über AK Info (Befehlsmodus)." } });
        if (error) return { ok: false, error: error.message };
        const orderId = id as string;
        link = `/auftraege/${orderId}`;
        for (const pid of personen) {
          const { error: e } = await supabase.rpc("set_order_member", { p_order: orderId, p_user: pid, p_task: null, p_remove: false });
          if (e) notes.push(`Person nicht eingetragen: ${e.message}`);
        }
        for (const g of geraete) {
          if (!isUuid(g.item_id)) continue;
          const { error: e } = await supabase.rpc("reserve_for_order", { p_order: orderId, p_item: g.item_id, p_quantity: Math.max(1, Number(g.menge) || 1) });
          if (e) notes.push(`${g.name}: ${e.message}`);
        }
        chatRef = { kind: "auftrag", ref: orderId };
      } else {
        let attendees = personen;
        if (a.fuer_alle === true && !attendees.length) {
          const { data: all } = await supabase.rpc("active_members");
          attendees = ((all ?? []) as Member[]).map((m) => m.id).filter((m) => m !== user.id);
        }
        const kind = ["besprechung", "probe", "wartung", "inventur"].includes(String(a.termin_art)) ? String(a.termin_art) : "besprechung";
        const { data: id, error } = await supabase.rpc("save_event", { p_id: null, p: { calendar_key: "ak", title: titel, kind, starts_at: beginn, ends_at: ende, location: ort, all_day: false, description: "Angelegt über AK Info (Befehlsmodus)." }, p_attendees: attendees });
        if (error) return { ok: false, error: error.message };
        link = `/kalender/${id as string}`;
        if (a.fuer_alle === true) chatRef = { kind: "zentral", ref: null };
      }

      // Sofort-Nachricht in den passenden Chat (zusätzlich zu den automatischen Benachrichtigungen)
      if (chatRef && can(user, "chat.use")) {
        const { data: conv } = await supabase.rpc("chat_for", { p_kind: chatRef.kind, p_ref: chatRef.ref });
        if (conv) {
          const names = personen.length ? ` Dabei: ${(await namesOf(supabase, personen)).join(", ")}.` : "";
          const tech = geraete.length ? ` Technik: ${geraete.map((g) => `${g.menge}× ${g.name}`).join(", ")}.` : "";
          await supabase.rpc("chat_send", { p_conv: conv, p_body: `📅 ${longFmt.format(new Date(beginn))} Uhr: ${titel}${ort ? ` (${ort})` : ""}.${names}${tech}`, p_reply_to: null, p_attachment: null });
        }
      }
      return { ok: true, message: `${art === "auftrag" ? "Auftrag" : "Termin"} angelegt, Beteiligte benachrichtigt, Erinnerungen geplant.${notes.length ? ` Hinweise: ${notes.join("; ")}` : ""}`, link };
    },
  },
  {
    kind: "write",
    permission: "ai.use",
    decl: { name: "auftrag_aus_vorlage", description: "Befehlsmodus: Auftrag aus einer freigegebenen Auftragsvorlage anlegen.", parameters: { type: "object", properties: {} } },
    async prepare() { return { ok: false, error: "Nur im Befehlsmodus." }; },
    async execute(a, { supabase, user }) {
      if (!can(user, "orders.create")) return { ok: false, error: "Dafür fehlt dir das Recht orders.create." };
      if (!isUuid(a.vorlage_id)) return { ok: false, error: "Ungültige Vorlage." };
      const datum = String(a.datum ?? "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(datum)) return { ok: false, error: "Ungültiges Datum." };
      const uhrzeit = String(a.uhrzeit ?? "");
      const ort = String(a.ort ?? "").slice(0, 120);
      const personen = (Array.isArray(a.personen) ? a.personen : []).filter(isUuid);
      const { data, error } = await supabase.rpc("order_from_template", { p_template: a.vorlage_id, p: { date: datum, start_time: uhrzeit, location: ort } });
      if (error) return { ok: false, error: error.message };
      const r = data as { order_id: string; notes: string[] };
      const notes = [...r.notes];
      for (const pid of personen) {
        const { error: e } = await supabase.rpc("set_order_member", { p_order: r.order_id, p_user: pid, p_task: null, p_remove: false });
        if (e) notes.push(`Person nicht eingetragen: ${e.message}`);
      }
      if (can(user, "chat.use")) {
        const { data: o } = await supabase.from("orders").select("title, starts_at, location").eq("id", r.order_id).maybeSingle();
        const { data: conv } = await supabase.rpc("chat_for", { p_kind: "auftrag", p_ref: r.order_id });
        if (o && conv) {
          const names = personen.length ? ` Dabei: ${(await namesOf(supabase, personen)).join(", ")}.` : "";
          await supabase.rpc("chat_send", { p_conv: conv, p_body: `📅 ${longFmt.format(new Date(o.starts_at))} Uhr: ${o.title}${o.location ? ` (${o.location})` : ""}.${names}`, p_reply_to: null, p_attachment: null });
        }
      }
      return { ok: true, message: `Auftrag aus der Vorlage „${String(a.vorlage ?? "")}“ angelegt, Beteiligte benachrichtigt, Erinnerungen geplant.${notes.length ? ` Hinweise: ${notes.join("; ")}` : ""}`, link: `/auftraege/${r.order_id}` };
    },
  },
  {
    kind: "write",
    permission: "ai.use",
    decl: { name: "erinnerung_anlegen", description: "Befehlsmodus: Erinnerung anlegen.", parameters: { type: "object", properties: {} } },
    async prepare() { return { ok: false, error: "Nur im Befehlsmodus." }; },
    async execute(a, { supabase }) {
      const { error } = await supabase.rpc("save_reminder", { p_id: null, p: { title: String(a.titel ?? "Erinnerung"), remind_at: String(a.zeitpunkt), audience: String(a.empfaenger ?? "ich") } });
      if (error) return { ok: false, error: error.message };
      return { ok: true, message: "Erinnerung angelegt.", link: "/erinnerungen" };
    },
  },
];

async function namesOf(supabase: SupabaseClient, ids: string[]): Promise<string[]> {
  const { data } = await supabase.rpc("active_members");
  const map = new Map(((data ?? []) as Member[]).map((m) => [m.id, m.name]));
  return ids.map((i) => map.get(i) ?? "Mitglied");
}
