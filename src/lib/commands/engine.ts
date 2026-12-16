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
import {
  detectIntent, extractFacts, factsFromMessages, findRange, matchScore, mergeFacts, parseCreate, parseDefect, parseLoan,
  parseReminder, parseReschedule, parseReturn, parseTask, type Facts, type Range, type SoundAction,
} from "./parse";

/**
 * Befehlsmodus von AK Info: führt erkannte Befehle mit den Rechten der Person aus.
 * Lesen sofort, Ändern nur als Vorschlag (Bestätigung im Chat), Sound im Browser.
 */

export interface CommandResult {
  text: string;
  /** Antwortknöpfe zum Antippen (werden als nächste Nachricht gesendet) */
  choices?: string[];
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
    case "aufgabe": return proposeTask(intent.text, today, ctx);
    case "ausleihen": return proposeLoan(intent.text, today, ctx);
    case "zurueckgeben": return proposeReturn(intent.text, ctx);
    case "defekt_melden": return proposeDefect(intent.text, ctx);
    case "verschieben": return proposeReschedule(intent.text, today, ctx);
    case "absagen": return proposeCancel(intent.query, ctx);
    case "wer_hat": return whoHas(intent.query, ctx);
    case "wer_dabei": return whoIsIn(intent.query, intent.date, ctx);
    case "checkliste": return openChecklist(intent.query, ctx);
    case "kontakt": return contactFor(intent.query, ctx);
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
    return { text: `Dafür brauche ich noch ${missing.join(", ")}. Schreib es einfach dazu – ich merke mir alles in diesem Chat.${known.length ? `\n\nBisher weiß ich:\n${bullet(known)}` : ""}`, choices: missingChoices(facts, today) };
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
  return { text: `Notiert. Bisher weiß ich:\n${bullet(factLines(f))}\n\n${next}`, choices: missing.length ? missingChoices(f, today) : ["Leg das an"] };
}

/** Antwortknöpfe für das, was als Nächstes fehlt (Datum vor Uhrzeit; einen Namen kann man nicht vorschlagen). */
function missingChoices(f: Facts, today: string): string[] | undefined {
  if (!f.date) {
    const wd = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
    const d = new Date(`${today}T12:00:00Z`).getUTCDay();
    return ["heute", "morgen", `am ${wd[5]}`, `am ${wd[6]}`].filter((x, i) => i < 2 || (i === 2 ? d !== 5 : d !== 6));
  }
  if (!f.start) return ["um 14 Uhr", "um 16 Uhr", "um 18 Uhr", "um 19 Uhr"];
  return undefined;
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

// ---------------- Aufgaben, Ausleihe, Defekt, Aufträge ändern ----------------

type OrderHit = { id: string; order_number: string; title: string; starts_at: string; ends_at: string; status: string; location: string | null; client: string | null; lead_id: string | null };
const dmy = (iso: string) => iso.split("-").reverse().join(".");

/** Aufträge, die die Person sehen darf, nach Ähnlichkeit zum Suchbegriff (Nummer oder Titel). */
async function matchOrders(query: string, supabase: SupabaseClient, onlyOpen = true): Promise<OrderHit[]> {
  let q = supabase.from("orders").select("id, order_number, title, starts_at, ends_at, status, location, client, lead_id").order("starts_at", { ascending: true }).limit(500);
  if (onlyOpen) q = q.not("status", "in", "(abgeschlossen,abgebrochen)");
  const { data } = await q;
  const rows = (data ?? []) as OrderHit[];
  const nr = /^a-?(\d+)$/i.exec(query.trim());
  if (nr) return rows.filter((r) => r.order_number === `A-${nr[1].padStart(5, "0")}`);
  return rows.map((r) => ({ r, s: matchScore(query, r.title) })).filter((x) => x.s >= 0.99).map((x) => x.r);
}

/** Eindeutigen Auftrag finden – sonst Rückfrage mit Knöpfen. */
async function oneOrder(query: string, ctx: Ctx, choice: (nr: string) => string, onlyOpen = true): Promise<{ order?: OrderHit; reply?: CommandResult }> {
  if (!can(ctx.user, "orders.view")) return { reply: noRight("orders.view") };
  const hits = await matchOrders(query, ctx.supabase, onlyOpen);
  if (!hits.length) return { reply: { text: `Ich finde keinen ${onlyOpen ? "offenen " : ""}Auftrag zu „${query}“. Prüfe den Namen oder nenne die Auftragsnummer (z. B. A-00012).` } };
  if (hits.length > 1) {
    const upcoming = hits.filter((h) => Date.parse(h.ends_at) > Date.now());
    if (upcoming.length === 1) return { order: upcoming[0] };
    return { reply: { text: "Ich habe mehrere passende Aufträge gefunden. Welchen meinst du?", choices: hits.slice(0, 4).map((h) => choice(h.order_number)) } };
  }
  return { order: hits[0] };
}

async function proposeTask(text: string, today: string, { supabase, user }: Ctx): Promise<CommandResult> {
  if (!can(user, "tasks.manage")) return noRight("tasks.manage");
  const p = parseTask(text, today);
  if (!p.title) return { text: "Wie soll die Aufgabe heißen? Schreib z. B. „Neue Aufgabe: Kabel aufrollen für Mia bis Freitag“." };
  const { data: memberRows } = await supabase.rpc("active_members");
  const members = (memberRows ?? []) as Member[];
  const people = p.peopleText ? resolvePeople(p.peopleText, members) : { found: [], ambiguous: [], unknown: [] };
  if (people.ambiguous.length) {
    const a = people.ambiguous[0];
    return { text: `Wen meinst du mit „${a.word}“?`, choices: a.options.slice(0, 4).map((o) => `Neue Aufgabe: ${p.title} für ${o.name}${p.due.date ? ` bis ${dmy(p.due.date)}` : ""}`) };
  }
  const due = p.due.date ? berlinLocalToIso(`${p.due.date}T${p.due.time ?? "18:00"}`) : null;
  const lines = [
    `Aufgabe „${p.title}“`,
    people.found.length ? `Zuständig: ${people.found.map((m) => m.name).join(", ")}` : "Noch niemand zuständig",
    due ? `Frist: ${longFmt.format(new Date(due))} Uhr` : "Ohne Frist",
    people.unknown.length ? `Unbekannte Personen (werden übergangen): ${people.unknown.join(", ")}` : null,
  ].filter(Boolean) as string[];
  return { text: "Soll ich diese Aufgabe anlegen?", proposal: { tool: "aufgabe_befehl", summary: lines.join("\n"), args: { titel: p.title, personen: people.found.map((m) => m.id), frist: due ?? "" } } };
}

async function proposeLoan(text: string, today: string, { supabase, user }: Ctx): Promise<CommandResult> {
  if (!can(user, "inventory.edit")) return { text: "Ausleihen trägt im AK Technik Center nur ein, wer Inventar bearbeiten darf. Sag einem Administrator oder Mitarbeiter Bescheid – er trägt die Ausleihe für dich ein." };
  const p = parseLoan(text, today);
  if (p.name.length < 2) return { text: "Welches Gerät möchtest du ausleihen? Z. B. „Ich nehme 2 Funkmikros bis Montag“." };
  const hits = (await matchItems(p.name, supabase)).filter((h) => !["defekt", "in_reparatur", "vermisst", "ausgemustert"].includes(h.condition));
  if (!hits.length) return { text: `Ich finde kein einsatzbereites Gerät zu „${p.name}“.` };
  if (hits.length > 1) return { text: "Welches Gerät genau?", choices: hits.slice(0, 4).map((h) => `Ich nehme ${p.qty} ${h.inventory_number}${p.due ? ` bis ${dmy(p.due)}` : ""}`) };
  const it = hits[0];
  const qty = Math.min(p.qty, it.quantity);
  return {
    text: "Soll ich die Ausleihe eintragen?",
    proposal: { tool: "ausleihe_befehl", summary: [`Ausleihe an dich: ${qty}× ${it.name} (${it.inventory_number})`, p.due ? `Zurück bis: ${dmy(p.due)}` : "Ohne Rückgabedatum"].join("\n"), args: { item_id: it.id, menge: qty, bis: p.due ?? "" } },
  };
}

type LoanRow = { id: string; quantity: number; due_at: string | null; item: { name: string; inventory_number: string } };

async function proposeReturn(text: string, { supabase, user }: Ctx): Promise<CommandResult> {
  if (!can(user, "inventory.edit")) return { text: "Rückgaben trägt nur ein, wer Inventar bearbeiten darf. Gib das Gerät bei einem Administrator oder Mitarbeiter ab." };
  const name = parseReturn(text);
  const { data } = await supabase.from("loans").select("id, quantity, due_at, item:items(name, inventory_number)").eq("borrower_id", user.id).is("returned_at", null).limit(50);
  const loans = (data ?? []) as unknown as LoanRow[];
  if (!loans.length) return { text: "Du hast gerade nichts ausgeliehen." };
  const hits = name.length >= 2 ? loans.filter((l) => matchScore(name, l.item.name) >= 0.99 || l.item.inventory_number.toLowerCase() === name) : loans;
  if (!hits.length) return { text: `Unter deinen Ausleihen finde ich nichts zu „${name}“.`, choices: loans.slice(0, 4).map((l) => `${l.item.inventory_number} zurückgegeben`) };
  if (hits.length > 1) return { text: "Welche Ausleihe gibst du zurück?", choices: hits.slice(0, 4).map((l) => `${l.item.inventory_number} zurückgegeben`) };
  const l = hits[0];
  return { text: "Soll ich die Rückgabe eintragen?", proposal: { tool: "rueckgabe_befehl", summary: `Rückgabe: ${l.quantity}× ${l.item.name} (${l.item.inventory_number})`, args: { loan_id: l.id } } };
}

async function proposeDefect(text: string, { supabase, user }: Ctx): Promise<CommandResult> {
  if (!can(user, "inventory.view")) return noRight("inventory.view");
  const p = parseDefect(text);
  if (p.name.length < 2) return { text: "Welches Gerät ist kaputt? Z. B. „Der Beamer im Raum 12 ist kaputt, die Lampe flackert“." };
  const hits = await matchItems(p.name, supabase);
  if (!hits.length) return { text: `Ich finde kein Gerät zu „${p.name}“. Nenne den Namen oder die Inventarnummer.` };
  if (hits.length > 1) return { text: "Welches Gerät genau?", choices: hits.slice(0, 4).map((h) => `${h.inventory_number} ist kaputt`) };
  const it = hits[0];
  return { text: "Soll ich das Gerät als defekt melden?", proposal: { tool: "defekt_befehl", summary: `Defekt melden: ${it.name} (${it.inventory_number})\nNotiz: ${p.note}\nDie Inventar-Verantwortlichen werden benachrichtigt.`, args: { item_id: it.id, notiz: p.note } } };
}

async function proposeReschedule(text: string, today: string, ctx: Ctx): Promise<CommandResult> {
  if (!can(ctx.user, "orders.edit")) return noRight("orders.edit");
  const p = parseReschedule(text, today);
  if (!p.date && !p.time) return { text: "Worauf soll ich verschieben? Z. B. „Verschieb das Frühlingskonzert auf 19 Uhr“ oder „… auf den 20.3. um 18 Uhr“." };
  const target = [p.date ? dmy(p.date) : "", p.time ? `${p.time} Uhr` : ""].filter(Boolean).join(" ");
  const { order, reply } = await oneOrder(p.name, ctx, (nr) => `Verschieb ${nr} auf ${target}`);
  if (!order) return reply!;
  const oldStart = new Date(order.starts_at);
  const dur = Date.parse(order.ends_at) - oldStart.getTime();
  const day = p.date ?? berlinDay(oldStart);
  const time = p.time ?? new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }).format(oldStart);
  const startIso = berlinLocalToIso(`${day}T${time}`);
  if (!startIso) return { text: "Das neue Datum verstehe ich nicht." };
  if (Date.parse(startIso) < Date.now()) return { text: "Der neue Zeitpunkt liegt in der Vergangenheit." };
  const endIso = new Date(Date.parse(startIso) + dur).toISOString();
  return {
    text: "Soll ich den Auftrag verschieben? Alle Beteiligten werden benachrichtigt.",
    proposal: { tool: "auftrag_verschieben_befehl", summary: `${order.order_number} „${order.title}“\nBisher: ${longFmt.format(oldStart)} Uhr\nNeu: ${longFmt.format(new Date(startIso))} Uhr (Dauer bleibt gleich)`, args: { order_id: order.id, beginn: startIso, ende: endIso } },
  };
}

async function proposeCancel(query: string, ctx: Ctx): Promise<CommandResult> {
  if (!can(ctx.user, "orders.edit")) return noRight("orders.edit");
  const { order, reply } = await oneOrder(query, ctx, (nr) => `Sag ${nr} ab`);
  if (!order) return reply!;
  return {
    text: "Soll ich den Auftrag absagen? Alle Beteiligten werden benachrichtigt, Reservierungen werden frei.",
    proposal: { tool: "auftrag_absagen_befehl", summary: `Absagen: ${order.order_number} „${order.title}“ am ${longFmt.format(new Date(order.starts_at))} Uhr`, args: { order_id: order.id } },
  };
}

async function whoHas(query: string | null, { supabase, user }: Ctx): Promise<CommandResult> {
  if (query === null) {
    const { data } = await supabase.from("loans").select("id, quantity, due_at, item:items(name, inventory_number)").eq("borrower_id", user.id).is("returned_at", null).limit(50);
    const rows = (data ?? []) as unknown as LoanRow[];
    if (!rows.length) return { text: "Du hast gerade nichts ausgeliehen." };
    return { text: `Du hast gerade ausgeliehen:\n${bullet(rows.map((r) => `${r.quantity}× ${r.item.name} (${r.item.inventory_number})${r.due_at ? ` – zurück bis ${dmy(r.due_at)}` : ""}`))}` };
  }
  if (!can(user, "inventory.view")) return noRight("inventory.view");
  const items = await matchItems(query, supabase);
  if (!items.length) return { text: `Ich finde kein Gerät zu „${query}“.` };
  const { data } = await supabase.from("loans").select("quantity, due_at, borrower_name, borrower_id, item_id").in("item_id", items.map((i) => i.id)).is("returned_at", null);
  const loans = (data ?? []) as { quantity: number; due_at: string | null; borrower_name: string | null; borrower_id: string | null; item_id: string }[];
  if (!loans.length) return { text: `${items.length === 1 ? `„${items[0].name}“ ist` : "Diese Geräte sind"} gerade nicht ausgeliehen.` };
  const ids = [...new Set(loans.map((l) => l.borrower_id).filter(Boolean) as string[])];
  const names = await namesOf(supabase, ids);
  const nameMap = new Map(ids.map((id, i) => [id, names[i]]));
  const itemName = new Map(items.map((i) => [i.id, `${i.name} (${i.inventory_number})`]));
  return { text: `Ausgeliehen:\n${bullet(loans.map((l) => `${l.quantity}× ${itemName.get(l.item_id)} – ${l.borrower_id ? nameMap.get(l.borrower_id) ?? "Mitglied" : l.borrower_name ?? "extern"}${l.due_at ? `, zurück bis ${dmy(l.due_at)}` : ""}`))}` };
}

async function whoIsIn(query: string | null, date: string | null, ctx: Ctx): Promise<CommandResult> {
  const { supabase, user } = ctx;
  if (query === null) {
    const { data } = await supabase.from("order_members").select("order:orders(order_number, title, starts_at, status)").eq("user_id", user.id).limit(200);
    type O = { order_number: string; title: string; starts_at: string; status: string };
    const rows = ((data ?? []) as unknown as { order: O | null }[])
      .map((r) => r.order).filter((o): o is O => Boolean(o) && !["abgeschlossen", "abgebrochen"].includes(o!.status) && Date.parse(o!.starts_at) > Date.now() - 86400_000)
      .filter((o) => !date || berlinDay(new Date(o.starts_at)) === date)
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    if (!rows.length) return { text: date ? `Am ${dmy(date)} bist du bei keinem Auftrag eingeteilt.` : "Du bist gerade bei keinem kommenden Auftrag eingeteilt." };
    return { text: `${date ? `Am ${dmy(date)}` : "Demnächst"} bist du eingeteilt bei:\n${bullet(rows.slice(0, 15).map((o) => `${when(o.starts_at)} – ${o.title} (${o.order_number})`))}` };
  }
  const { order, reply } = await oneOrder(query, ctx, (nr) => `Wer ist bei ${nr} dabei?`, false);
  if (!order) return reply!;
  const { data } = await supabase.from("order_members").select("user_id, task").eq("order_id", order.id);
  const rows = (data ?? []) as { user_id: string; task: string | null }[];
  const names = await namesOf(supabase, rows.map((r) => r.user_id));
  const lead = order.lead_id ? (await namesOf(supabase, [order.lead_id]))[0] : null;
  if (!rows.length && !lead) return { text: `Bei „${order.title}“ ist noch niemand eingeteilt.` };
  return { text: `${order.title} (${when(order.starts_at)}):\n${bullet([lead ? `Leitung: ${lead}` : null, ...rows.map((r, i) => `${names[i]}${r.task ? ` – ${r.task}` : ""}`)].filter(Boolean) as string[])}` };
}

async function openChecklist(query: string, ctx: Ctx): Promise<CommandResult> {
  const { order, reply } = await oneOrder(query, ctx, (nr) => `Was fehlt noch bei ${nr}?`);
  if (!order) return reply!;
  const { data } = await ctx.supabase.from("order_checklist").select("text, done").eq("order_id", order.id).order("sort");
  const rows = (data ?? []) as { text: string; done: boolean }[];
  if (!rows.length) return { text: `„${order.title}“ hat noch keine Checkliste.` };
  const open = rows.filter((r) => !r.done);
  if (!open.length) return { text: `Bei „${order.title}“ ist alles erledigt (${rows.length} von ${rows.length}).` };
  return { text: `Bei „${order.title}“ ist noch offen (${rows.length - open.length} von ${rows.length} erledigt):\n${bullet(open.map((r) => r.text))}` };
}

async function contactFor(query: string, ctx: Ctx): Promise<CommandResult> {
  const { order, reply } = await oneOrder(query, ctx, (nr) => `Ansprechpartner für ${nr}`, false);
  if (!order) return reply!;
  const lead = order.lead_id ? (await namesOf(ctx.supabase, [order.lead_id]))[0] : null;
  return { text: `${order.title} (${order.order_number}):\n${bullet([`Auftraggeber: ${order.client ?? "nicht eingetragen"}`, `Leitung im AK: ${lead ?? "nicht eingetragen"}`, `Ort: ${order.location ?? "nicht eingetragen"}`])}` };
}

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
  {
    kind: "write",
    permission: "ai.use",
    decl: { name: "aufgabe_befehl", description: "Befehlsmodus: Aufgabe anlegen.", parameters: { type: "object", properties: {} } },
    async prepare() { return { ok: false, error: "Nur im Befehlsmodus." }; },
    async execute(a, { supabase, user }) {
      if (!can(user, "tasks.manage")) return { ok: false, error: "Dafür fehlt dir das Recht tasks.manage." };
      const personen = (Array.isArray(a.personen) ? a.personen : []).filter(isUuid);
      const { data, error } = await supabase.rpc("save_task", {
        p_id: null,
        p: { title: String(a.titel ?? "").slice(0, 120), description: "Angelegt über AK Info (Befehlsmodus).", type_id: "", priority: "mittel", due_at: String(a.frist ?? ""), order_id: "", team_id: "", responsible_id: "", open_for_volunteers: false, max_volunteers: "", needs_approval: false, recurrence: "keine" },
        p_assignees: personen,
      });
      if (error) return { ok: false, error: error.message };
      return { ok: true, message: `Aufgabe angelegt${personen.length ? ", Zuständige benachrichtigt" : ""}.`, link: `/aufgaben/${data as string}` };
    },
  },
  {
    kind: "write",
    permission: "ai.use",
    decl: { name: "ausleihe_befehl", description: "Befehlsmodus: Gerät an sich selbst ausleihen.", parameters: { type: "object", properties: {} } },
    async prepare() { return { ok: false, error: "Nur im Befehlsmodus." }; },
    async execute(a, { supabase, user }) {
      if (!isUuid(a.item_id)) return { ok: false, error: "Ungültiges Gerät." };
      const bis = /^\d{4}-\d{2}-\d{2}$/.test(String(a.bis ?? "")) ? String(a.bis) : null;
      const { error } = await supabase.rpc("loan_item", { p_id: a.item_id, p_borrower: user.id, p_borrower_name: null, p_quantity: Math.max(1, Number(a.menge) || 1), p_due: bis, p_note: "Über AK Info eingetragen." });
      if (error) return { ok: false, error: error.message };
      return { ok: true, message: "Ausleihe eingetragen.", link: `/inventar/${a.item_id}` };
    },
  },
  {
    kind: "write",
    permission: "ai.use",
    decl: { name: "rueckgabe_befehl", description: "Befehlsmodus: Ausleihe zurückgeben.", parameters: { type: "object", properties: {} } },
    async prepare() { return { ok: false, error: "Nur im Befehlsmodus." }; },
    async execute(a, { supabase }) {
      if (!isUuid(a.loan_id)) return { ok: false, error: "Ungültige Ausleihe." };
      const { error } = await supabase.rpc("return_loan", { p_loan: a.loan_id, p_condition: null, p_note: "Über AK Info zurückgegeben." });
      if (error) return { ok: false, error: error.message };
      return { ok: true, message: "Rückgabe eingetragen.", link: "/inventar" };
    },
  },
  {
    kind: "write",
    permission: "ai.use",
    decl: { name: "defekt_befehl", description: "Befehlsmodus: Gerät als defekt melden.", parameters: { type: "object", properties: {} } },
    async prepare() { return { ok: false, error: "Nur im Befehlsmodus." }; },
    async execute(a, { supabase }) {
      if (!isUuid(a.item_id)) return { ok: false, error: "Ungültiges Gerät." };
      const { error } = await supabase.rpc("report_item_defect", { p_id: a.item_id, p_note: String(a.notiz ?? "").slice(0, 300) });
      if (error) return { ok: false, error: error.message };
      return { ok: true, message: "Als defekt gemeldet – die Inventar-Verantwortlichen sind benachrichtigt.", link: `/inventar/${a.item_id}` };
    },
  },
  {
    kind: "write",
    permission: "ai.use",
    decl: { name: "auftrag_verschieben_befehl", description: "Befehlsmodus: Auftrag verschieben.", parameters: { type: "object", properties: {} } },
    async prepare() { return { ok: false, error: "Nur im Befehlsmodus." }; },
    async execute(a, { supabase, user }) {
      if (!can(user, "orders.edit")) return { ok: false, error: "Dafür fehlt dir das Recht orders.edit." };
      if (!isUuid(a.order_id)) return { ok: false, error: "Ungültiger Auftrag." };
      const { data: o, error: e1 } = await supabase.from("orders").select("*").eq("id", a.order_id).maybeSingle();
      if (e1 || !o) return { ok: false, error: "Auftrag nicht gefunden." };
      const shift = Date.parse(String(a.beginn)) - Date.parse(o.starts_at);
      const move = (iso: string | null) => (iso ? new Date(Date.parse(iso) + shift).toISOString() : "");
      const { error } = await supabase.rpc("save_order", { p_id: o.id, p: {
        title: o.title, type_id: o.type_id ?? "", priority: o.priority, description: o.description, location: o.location ?? "", client: o.client ?? "",
        lead_id: o.lead_id ?? "", starts_at: String(a.beginn), ends_at: String(a.ende), setup_from: move(o.setup_from), teardown_until: move(o.teardown_until),
        requirements: o.requirements, setup_plan: o.setup_plan,
      } });
      if (error) return { ok: false, error: error.message };
      return { ok: true, message: "Auftrag verschoben – Kalender, Reservierungen und Erinnerungen sind angepasst, Beteiligte benachrichtigt.", link: `/auftraege/${o.id}` };
    },
  },
  {
    kind: "write",
    permission: "ai.use",
    decl: { name: "auftrag_absagen_befehl", description: "Befehlsmodus: Auftrag absagen.", parameters: { type: "object", properties: {} } },
    async prepare() { return { ok: false, error: "Nur im Befehlsmodus." }; },
    async execute(a, { supabase, user }) {
      if (!can(user, "orders.edit")) return { ok: false, error: "Dafür fehlt dir das Recht orders.edit." };
      if (!isUuid(a.order_id)) return { ok: false, error: "Ungültiger Auftrag." };
      const { error } = await supabase.rpc("set_order_status", { p_order: a.order_id, p_status: "abgebrochen" });
      if (error) return { ok: false, error: error.message };
      return { ok: true, message: "Auftrag abgesagt, Beteiligte benachrichtigt.", link: `/auftraege/${a.order_id}` };
    },
  },
];

async function namesOf(supabase: SupabaseClient, ids: string[]): Promise<string[]> {
  const { data } = await supabase.rpc("active_members");
  const map = new Map(((data ?? []) as Member[]).map((m) => [m.id, m.name]));
  return ids.map((i) => map.get(i) ?? "Mitglied");
}
