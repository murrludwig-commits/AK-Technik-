/**
 * Befehlserkennung für AK Info ohne KI: feste Regeln für deutsche Sätze.
 * Reine Funktionen ohne Datenbank – gut testbar. Zeiten gelten in deutscher Zeit.
 */
import { addDays, weekdayMonday } from "@/lib/time";

export type Intent =
  | { kind: "hilfe" }
  | { kind: "anlegen"; text: string }
  | { kind: "angaben"; text: string }
  | { kind: "aufgabe"; text: string }
  | { kind: "ausleihen"; text: string }
  | { kind: "zurueckgeben"; text: string }
  | { kind: "defekt_melden"; text: string }
  | { kind: "verschieben"; text: string }
  | { kind: "absagen"; query: string }
  | { kind: "wer_hat"; query: string | null }
  | { kind: "wer_dabei"; query: string | null; date: string | null }
  | { kind: "checkliste"; query: string }
  | { kind: "kontakt"; query: string }
  | { kind: "termine"; range: Range }
  | { kind: "auftraege"; range: Range }
  | { kind: "defekt" }
  | { kind: "geraet_suchen"; query: string }
  | { kind: "verfuegbar"; query: string; range: Range | null }
  | { kind: "aufgaben" }
  | { kind: "erinnerungen" }
  | { kind: "erinnern"; text: string }
  | { kind: "suchen"; query: string }
  | { kind: "sound"; action: SoundAction }
  | { kind: "unbekannt" };

export type SoundAction =
  | { cmd: "play"; name: string }
  | { cmd: "stop" }
  | { cmd: "toggle" }
  | { cmd: "next" }
  | { cmd: "goal"; side: "a" | "b"; minus: boolean };

export interface Range { from: string; to: string; label: string }

const WEEKDAYS = ["montag", "dienstag", "mittwoch", "donnerstag", "freitag", "samstag", "sonntag"];
const MONTHS = ["januar", "februar", "maerz", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "dezember"];
const MONTH_RE = "(januar|jan|februar|feb|maerz|maer|april|apr|mai|juni|jun|juli|jul|august|aug|september|sept|sep|oktober|okt|november|nov|dezember|dez)";

export function norm(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

/** Für die Erkennung: klein, Umlaute umgeschrieben (Wortgrenzen in RegExp kennen keine Umlaute). */
export function fold(s: string): string {
  return norm(s).toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[„“”»«]/g, '"');
}

function monthIndex(m: string): number {
  const x = m.toLowerCase().replace(/\.$/, "");
  return MONTHS.findIndex((n) => n.startsWith(x.slice(0, 3)));
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Jahr wählen: ohne Jahresangabe das nächste Vorkommen (ab heute). */
function withYear(today: string, month: number, day: number, year?: number): string | null {
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  let y = year ?? Number(today.slice(0, 4));
  if (y < 100) y += 2000;
  let iso = `${y}-${pad(month + 1)}-${pad(day)}`;
  if (year === undefined && iso < today) iso = `${y + 1}-${pad(month + 1)}-${pad(day)}`;
  const d = new Date(`${iso}T12:00:00Z`);
  return d.getUTCMonth() === month && d.getUTCDate() === day ? iso : null;
}

export interface DateHit { date: string; match: string }

/** Datum im Text finden (heute, morgen, übermorgen, Wochentage, 12.3., 12. März, in 2 Wochen …). */
export function findDate(text: string, today: string): DateHit | null {
  const t = fold(text);
  let m: RegExpExecArray | null;
  if ((m = /\b(uebermorgen)\b/.exec(t))) return { date: addDays(today, 2), match: m[0] };
  if ((m = /\b(morgen)\b/.exec(t))) return { date: addDays(today, 1), match: m[0] };
  if ((m = /\b(heute)\b/.exec(t))) return { date: today, match: m[0] };
  if ((m = /\b(\d{1,2})\.\s?(\d{1,2})\.(?:\s?(\d{2,4}))?/.exec(t))) {
    const d = withYear(today, Number(m[2]) - 1, Number(m[1]), m[3] ? Number(m[3]) : undefined);
    if (d) return { date: d, match: m[0] };
  }
  if ((m = new RegExp(`\\b(\\d{1,2})\\.?\\s+${MONTH_RE}\\.?(?:\\s+(\\d{4}))?`).exec(t))) {
    const d = withYear(today, monthIndex(m[2]), Number(m[1]), m[3] ? Number(m[3]) : undefined);
    if (d) return { date: d, match: m[0] };
  }
  if ((m = /\bin\s+(\d{1,2}|einer|einem|zwei|drei|vier)\s+(tag|tagen|woche|wochen)\b/.exec(t))) {
    const words: Record<string, number> = { einer: 1, einem: 1, zwei: 2, drei: 3, vier: 4 };
    const n = words[m[1]] ?? Number(m[1]);
    return { date: addDays(today, m[2].startsWith("woche") ? n * 7 : n), match: m[0] };
  }
  const wd = new RegExp(`\\b(?:(naechsten|kommenden|uebernaechsten)\\s+|am\\s+|diesen\\s+)?(${WEEKDAYS.join("|")})\\b`).exec(t);
  if (wd) {
    const target = WEEKDAYS.indexOf(wd[2]);
    const cur = weekdayMonday(today);
    let diff = (target - cur + 7) % 7;
    if (diff === 0) diff = 7; // „am Freitag“ an einem Freitag = nächste Woche
    if (wd[1] && /ueber/.test(wd[1])) diff += 7;
    return { date: addDays(today, diff), match: wd[0] };
  }
  return null;
}

export interface TimeHit { start: string; end: string | null; match: string }

function hm(h: string, min?: string): string | null {
  const H = Number(h), M = min ? Number(min) : 0;
  if (H > 23 || M > 59) return null;
  return `${pad(H)}:${pad(M)}`;
}

/** Uhrzeit(en): „um 18 Uhr“, „18:30“, „von 14 bis 16 Uhr“, „18.30 Uhr“, „halb 7“ (= 18:30 bei Nachmittagswerten). */
export function findTime(text: string): TimeHit | null {
  const t = fold(text);
  let m: RegExpExecArray | null;
  const T = "(\\d{1,2})(?:[:.](\\d{2}))?";
  if ((m = new RegExp(`\\b(?:von\\s+)?${T}\\s*(?:uhr\\s*)?(?:bis|-|–)\\s*${T}\\s*uhr\\b`).exec(t)) || (m = new RegExp(`\\bvon\\s+${T}\\s*(?:uhr\\s*)?(?:bis|-|–)\\s*${T}\\b`).exec(t))) {
    const s = hm(m[1], m[2]), e = hm(m[3], m[4]);
    if (s && e) return { start: s, end: e, match: m[0] };
  }
  if ((m = /\bhalb\s+(\d{1,2})\b/.exec(t))) {
    let h = Number(m[1]) - 1;
    if (h < 7) h += 12;
    return { start: `${pad(h)}:30`, end: null, match: m[0] };
  }
  if ((m = new RegExp(`\\b(?:um|ab|gegen)\\s+${T}(?:\\s*uhr)?\\b`).exec(t)) || (m = new RegExp(`\\b${T}\\s*uhr\\b`).exec(t)) || (m = /\b(\d{1,2}):(\d{2})\b/.exec(t))) {
    const s = hm(m[1], m[2]);
    if (s) {
      const rest = t.slice(m.index + m[0].length);
      const e = new RegExp(`^\\s*(?:bis|-|–)\\s*${T}`).exec(rest);
      return { start: s, end: e ? hm(e[1], e[2]) : null, match: m[0] + (e ? e[0] : "") };
    }
  }
  return null;
}

const LOC_PREP = "(?:in der|in dem|im|in|auf dem|auf der|am|beim|bei der|ort:?)";
const STOP = new Set(["um", "am", "ab", "mit", "und", "für", "fuer", "wir", "es", "von", "bis", "dabei", "brauchen", "benötigen", "zum", "zur", "die", "der", "das", "den", "dem", "uhr", "heute", "morgen", "übermorgen", "nächsten", "kommenden", "sind", "ist", "sollen", "bitte"]);

/** Ort: „in der Aula“, „im Musiksaal“, „Raum 204“, „Ort: Sporthalle“. */
export function findLocation(text: string): string | null {
  const ort = /\bort:?\s+([^,;.]+)/i.exec(text);
  if (ort) {
    const o = ort[1].trim().replace(/^(?:ist|wird|lautet|soll sein)\s+/i, "").replace(/^(?:die|der|das|in der|in dem|im|in|auf dem|auf der|am|beim)\s+/i, "").trim();
    if (o) return o.slice(0, 120);
  }
  const raum = /\b(raum\s+[a-z]?\d+[a-z]?)\b/i.exec(text);
  if (raum) return raum[1].replace(/^raum/i, "Raum");
  const re = new RegExp(`\\b${LOC_PREP}\\s+((?:[A-ZÄÖÜ][\\wäöüß\\-]*)(?:\\s+(?:[A-ZÄÖÜ][\\wäöüß\\-]*|\\d+))*)`, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const words = m[1].split(" ").filter((w) => !STOP.has(w.toLowerCase()));
    const cand = words.join(" ").trim();
    if (!cand) continue;
    const low = cand.toLowerCase();
    if (WEEKDAYS.includes(low) || MONTHS.includes(low) || /^\d+$/.test(cand)) continue;
    return cand.slice(0, 120);
  }
  return null;
}

export type CreateKind = "auftrag" | "termin";
const ORDER_WORDS = /\b(auftrag|veranstaltung|konzert|auffuehrung|fest|feier|gala|abschlussfeier|theater|show|ball|disco|party|gottesdienst|messe|lesung|vortrag|einschulung|sommerfest|weihnachtsfeier)\b/i;
const EVENT_WORDS: [RegExp, string, string][] = [
  [/\b(treffen|teamtreffen|ak-treffen|ak treffen)\b/i, "Treffen", "besprechung"],
  [/\b(besprechung|sitzung|meeting)\b/i, "Besprechung", "besprechung"],
  [/\b(probe|generalprobe|soundcheck)\b/i, "Probe", "probe"],
  [/\b(wartung)\b/i, "Wartung", "wartung"],
  [/\b(inventur)\b/i, "Inventur", "inventur"],
];

export interface CreateParse {
  kind: CreateKind;
  eventKind: string;
  title: string | null;
  date: string | null;
  start: string | null;
  end: string | null;
  location: string | null;
  forAll: boolean;
  /** Rohtext der Bedarfsliste („4 Mikrofone und das Mischpult“) */
  needs: { qty: number; name: string }[];
  /** Rohtext nach „dabei sind / mit …“ */
  peopleText: string;
}

const NUMBER_WORDS: Record<string, number> = { ein: 1, eine: 1, einen: 1, einem: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, fuenf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12, zwoelf: 12 };

/** Bedarf: „wir brauchen 4 Mikrofone, 2 Lautsprecher und das Mischpult“. */
export function findNeeds(text: string): { qty: number; name: string }[] {
  const m = /\b(?:brauchen|benötigen|benoetigen|braucht|benötigt|mit technik:?|technik:?|geräte:?|geraete:?|bedarf:?)\s+(.+?)(?:[.;]|\s+(?:und\s+)?(?:dabei sind|dabei ist|mit dabei|team:?|verantwortlich|leitung)\b|$)/i.exec(text);
  if (!m) return [];
  return m[1]
    .split(/\s*(?:,|\bund\b|\bsowie\b|\+)\s*/i)
    .map((part) => part.trim().replace(/^(?:das|die|den|der|dem|unser(?:e|en)?)\s+/i, ""))
    .filter(Boolean)
    .map((part) => {
      const q = /^(\d{1,3})\s*x?\s+(.+)$/i.exec(part) || new RegExp(`^(${Object.keys(NUMBER_WORDS).join("|")})\\s+(.+)$`, "i").exec(part);
      if (q) return { qty: /^\d/.test(q[1]) ? Number(q[1]) : NUMBER_WORDS[q[1].toLowerCase()], name: q[2].trim() };
      return { qty: 1, name: part };
    })
    .filter((n) => n.name.length >= 2 && n.qty >= 1 && n.qty <= 500);
}

/** Personen-Teil: „dabei sind Mia und Max“, „mit Mia, Max“, „Team: …“, „für Mia“. */
export function findPeopleText(text: string): string {
  const m = /\b(?:dabei sind|dabei ist|mit dabei(?: sind)?|team:?|helfer:?|leute:?|personen:?|eingeladen(?: sind)?|einladen:?)\s+(.+?)(?:[.;]|$)/i.exec(text);
  return m ? m[1] : "";
}

/** Titel: Text in Anführungszeichen, sonst Wörter nach dem Schlüsselwort bis zu einem Stoppwort. */
export function findTitle(text: string): string | null {
  const q = /[„"“»']([^"“”«']{2,80})["“”«']/.exec(text);
  if (q) return q[1].trim();
  const named = /\b(?:name|titel|bezeichnung)(?:\s+(?:ist|lautet|soll sein))?\s*:?\s+(.+)$|\b(?:hei(?:ß|ss)t|nennt sich|nennen wir)\s+(?:das\s+|es\s+|der auftrag\s+|die veranstaltung\s+)?(.+)$/i.exec(text);
  if (named) {
    const t = (named[1] ?? named[2]).split(/[,;.]|\s+(?:am|um|im|in der|in|ab|von)\s+/i)[0].trim();
    if (t.length >= 2 && t.length <= 80) return t;
  }
  const kw = /\b(?:auftrag|veranstaltung|termin|eintrag)\s+(?:für\s+(?:das|die|den)\s+|zum\s+|zur\s+|namens\s+|mit dem namen\s+)?(.+)$/i.exec(text);
  if (!kw) return null;
  const words: string[] = [];
  for (const w of kw[1].split(" ")) {
    const low = w.toLowerCase().replace(/[,.;:]$/, "");
    if (STOP.has(low) || /^(in|im|auf|bei|beim|ort|raum)$/.test(low) || /^\d/.test(low) || WEEKDAYS.includes(low)) break;
    words.push(w.replace(/[,.;:]$/, ""));
    if (/[,.;:]$/.test(w) || words.length >= 6) break;
  }
  const t = words.join(" ").trim();
  return t.length >= 2 ? t : null;
}

/** „auffuehrung“ → „Aufführung“ (für Titel aus Schlüsselwörtern). */
function titleCase(w: string): string {
  const u = w.replace(/ae/g, "ä").replace(/oe/g, "ö").replace(/ue/g, "ü");
  return u[0].toUpperCase() + u.slice(1);
}

export function parseCreate(text: string, today: string): CreateParse {
  const t = norm(text).replace(new RegExp(CONTEXT_CREATE.source, "gi"), " ").replace(/\s+/g, " ").trim();
  const date = findDate(t, today);
  const time = findTime(t);
  const f = fold(t);
  const isOrder = ORDER_WORDS.test(f);
  const ev = EVENT_WORDS.find(([re]) => re.test(f));
  let title = findTitle(t);
  if (!title && ev && !isOrder) title = ev[1];
  if (!title && isOrder) {
    const w = ORDER_WORDS.exec(f)!;
    if (!/^(auftrag|veranstaltung)$/i.test(w[1])) title = titleCase(w[1]);
  }
  return {
    kind: isOrder || !ev ? "auftrag" : "termin",
    eventKind: ev?.[2] ?? "besprechung",
    title,
    date: date?.date ?? null,
    start: time?.start ?? null,
    end: time?.end ?? null,
    location: findLocation(t),
    forAll: /\b(fuer alle|an alle|alle mitglieder|alle leute|alle sollen|ganzer ak|ganze ak|alle)\b/i.test(f) && !findPeopleText(t),
    needs: findNeeds(t),
    peopleText: findPeopleText(t),
  };
}

/** Zeitraum für Übersichten: heute, morgen, diese/nächste Woche, dieser Monat; Standard: nächste 14 Tage. */
export function findRange(text: string, today: string): Range {
  const t = fold(text);
  const mon = addDays(today, -weekdayMonday(today));
  if (/\bheute\b/.test(t)) return { from: today, to: today, label: "heute" };
  if (/\buebermorgen|uebermorgen\b/.test(t)) return { from: addDays(today, 2), to: addDays(today, 2), label: "übermorgen" };
  if (/\bmorgen\b/.test(t)) return { from: addDays(today, 1), to: addDays(today, 1), label: "morgen" };
  if (/\b(naechste|naechste|kommende)n?\s+woche\b/.test(t)) return { from: addDays(mon, 7), to: addDays(mon, 13), label: "nächste Woche" };
  if (/\b(diese|dieser|aktuelle)n?\s+woche\b|\bwoche\b/.test(t)) return { from: today, to: addDays(mon, 6), label: "diese Woche" };
  if (/\b(diesen|dieser)\s+monat\b|\bmonat\b/.test(t)) {
    const end = new Date(`${today.slice(0, 8)}01T12:00:00Z`);
    end.setUTCMonth(end.getUTCMonth() + 1);
    end.setUTCDate(0);
    return { from: today, to: end.toISOString().slice(0, 10), label: "diesen Monat" };
  }
  const d = findDate(t, today);
  if (d) return { from: d.date, to: d.date, label: `am ${d.date.slice(8, 10)}.${d.date.slice(5, 7)}.` };
  return { from: today, to: addDays(today, 13), label: "in den nächsten 14 Tagen" };
}

/** Sound-Befehle für das Signalpult. */
export function parseSound(text: string): SoundAction | null {
  const t = fold(text);
  if (/^(stopp?|stop alles|alles stopp|ruhe|musik aus|sound aus|aus)[!.]?$/.test(t) || /\b(stopp?|beende)\b.*\b(sound|musik|ton|alles|signalpult)\b/.test(t)) return { cmd: "stop" };
  if (/\b(uhr|spielzeit|timer|countdown)\b.*\b(start|starte|starten|pause|pausieren|anhalten|weiter)\b|\b(start|starte|pausiere|halte)\b.*\b(uhr|spielzeit|timer)\b|\banpfiff\b|\babpfiff\b/.test(t)) return { cmd: "toggle" };
  if (/^(weiter|naechstes spiel|naechstes spiel|naechster schritt)[!.]?$/.test(t)) return { cmd: "next" };
  const goal = /\btor\b.*\b(links|rechts|heim|gast|team a|team b)\b|\b(links|rechts)\b.*\btor\b/.exec(t);
  if (goal) {
    const side = /links|heim|team a/.test(goal[0]) ? "a" : "b";
    return { cmd: "goal", side, minus: /\b(zurueck|zurueck|weg|abziehen|minus|nimm|entfern)/.test(t) };
  }
  const play = /^(?:bitte\s+)?(?:spiel(?:e)?|spiel mal|mach|starte|play|abspielen:?)\s+(?:den|die|das|mal|bitte|einen|eine|ein)?\s*(.+?)(?:\s+ab)?(?:\s+bitte)?[!.]?$/.exec(t);
  if (play && play[1] && !/\b(spiel|spielplan)\b/.test(play[1])) return { cmd: "play", name: play[1].replace(/^(sound|ton|jingle)\s+/, "").trim() };
  return null;
}

const SEARCH_FILLER = new Set(["anleitung", "anleitungen", "handbuch", "bedienungsanleitung", "zum", "zur", "zu", "der", "die", "das", "dem", "den", "über", "ueber", "von", "im", "in", "beim", "bei", "nach", "mir", "dokument", "dokumenten"]);

/** Erkennt, was die Person möchte. Reihenfolge ist wichtig (spezifisch vor allgemein). */
/** „Erstelle einen Auftrag aus den Infos“, „leg das an“, „mach daraus einen Termin“ – nutzt das im Chat Gesammelte. */
export const CONTEXT_CREATE = /\b(?:aus|mit)\s+(?:den|diesen|meinen|allen|deinen|obigen|den obigen|den bisherigen)\s+(?:infos?|informationen|angaben|daten|details|sachen)\b|\bdaraus\b|\b(?:leg|lege|trag|trage|mach|mache|erstell|erstelle)\s+(?:das|es|ihn|sie)\s+(?:jetzt\s+)?(?:an|ein|fertig)\b|^(?:jetzt\s+)?(?:anlegen|eintragen|erstellen|so anlegen|leg an|los)[.!]*$/;

export function detectIntent(text: string, today: string): Intent {
  const t = norm(text);
  const low = fold(t);
  if (!low || /^(hilfe|help|\?|was kannst du( alles)?\??|befehle|was geht)$/.test(low)) return { kind: "hilfe" };
  if (CONTEXT_CREATE.test(low)) return { kind: "anlegen", text: t };
  const sound = parseSound(t);
  if (sound) return { kind: "sound", action: sound };
  // ---- Fragen: Ausleihen, Beteiligte, Checkliste, Ansprechpartner
  if (/\b(?:was|welche geraete|welche sachen)\s+(?:habe|hab)\s+ich\s+(?:noch\s+|gerade\s+)?(?:ausgeliehen|geliehen)\b|\bmeine ausleihen\b/.test(low)) return { kind: "wer_hat", query: null };
  let mq: RegExpExecArray | null;
  if ((mq = /^wer\s+hat\s+(?:gerade\s+|noch\s+|eigentlich\s+)?(?:den|die|das|unser(?:e|en)?|ein(?:e|en)?)?\s*(.+?)\s*\??$/.exec(low)) && !/\b(zeit|lust|dienst)\b/.test(mq[1])) return { kind: "wer_hat", query: cleanName(mq[1]) };
  if (/^bin\s+ich\b.*\b(eingeteilt|dabei|eingetragen|eingeplant)\b/.test(low)) return { kind: "wer_dabei", query: null, date: findDate(t, today)?.date ?? null };
  if ((mq = /^wer\s+(?:ist|sind|macht|machen|hilft|helfen)\s+(?:alles\s+|denn\s+)?(?:beim|bei der|bei dem|bei|im|in der|fuer (?:das|den|die))\s+(.+?)\s*(?:dabei|mit|eingeteilt|eingetragen)?\s*\??$/.exec(low))) return { kind: "wer_dabei", query: cleanName(mq[1]), date: null };
  if ((mq = /\b(?:was fehlt(?: noch)?|was ist noch offen|offene punkte|checkliste)\s+(?:beim|bei der|bei dem|bei|fuer das|fuer den|fuer die|fuer|vom|von der|von|zum|zur|im)\s+(.+?)\s*\??$/.exec(low))) return { kind: "checkliste", query: cleanName(mq[1]) };
  if ((mq = /\b(?:ansprechpartner(?:in)?|kontakt(?:person)?|auftraggeber(?:in)?)\s+(?:fuer das|fuer den|fuer die|fuer|bei der|bei dem|beim|bei|vom|von der|von|zum|zur|im|in der)\s+(.+?)\s*\??$/.exec(low))) return { kind: "kontakt", query: cleanName(mq[1]) };
  // ---- Ändern: Aufgaben, Ausleihe, Rückgabe, Defekt, Verschieben, Absagen
  if (/\b(?:neue aufgabe|aufgabe:|aufgabe anlegen|aufgabe erstellen|to-?do:)|\b(?:lege?|erstelle?|mach|trag(?:e)?)\s+(?:eine\s+|ne\s+)?(?:neue\s+)?aufgabe\b/.test(low)) return { kind: "aufgabe", text: t };
  if (/^(?:ich\s+)?(?:nehme|leihe|borge|hole)\s+(?:mir\s+)?\S/.test(low) || /\b(?:ausleihen|leih(?:e)? mir)\b/.test(low)) return { kind: "ausleihen", text: t };
  if (/\b(?:zurueckgegeben|zurueckgebracht|abgegeben|zurueckgeben|zurueckbringen)\b|\b(?:gebe|bringe)\b.+\bzurueck\b/.test(low)) return { kind: "zurueckgeben", text: t };
  if (!/^(?:welche|was|zeig|zeige|liste|gibt es)\b/.test(low) && (/\b(?:ist|sind|wurde|wurden|scheint)\b.*\b(?:kaputt|defekt|beschaedigt|kaputtgegangen|hinueber)\b/.test(low) || /\b(?:funktioniert|funktionieren|geht|gehen)\s+nicht(?:\s+mehr)?\b/.test(low))) return { kind: "defekt_melden", text: t };
  if (/^(?:bitte\s+)?(?:verschieb(?:e)?|verleg(?:e)?)\s+.+\s+(?:auf|nach)\s+.+$/.test(low)) return { kind: "verschieben", text: t };
  if ((mq = /^(?:bitte\s+)?sag(?:e)?\s+(?:den\s+|die\s+|das\s+)?(.+?)\s+ab[.!]*$/.exec(low)) || (mq = /^(?:den\s+|die\s+|das\s+)?(.+?)\s+absagen[.!]*$/.exec(low))) return { kind: "absagen", query: cleanName(mq[1]) };
  if (/^(erinnere|erinner)\s+(mich|uns|alle)\b/.test(low) || /\berinnerung\b.*\b(an|fuer|fuer|um|am)\b/.test(low) && /\b(neue|lege|leg|setz|erstell|mach)/.test(low)) return { kind: "erinnern", text: t };
  if (/\b(meine|zeig|zeige|welche|liste)?\s*erinnerungen\b/.test(low)) return { kind: "erinnerungen" };
  if (/\b(lege?|leg|erstelle?|mach|trag|trage|plane?|neue[rn]?|neues|anlegen|eintragen|setze?)\b/.test(low) && (ORDER_WORDS.test(low) || EVENT_WORDS.some(([re]) => re.test(low)))) {
    return { kind: "anlegen", text: t };
  }
  // Aussagen über den geplanten Auftrag („Der Termin ist am Freitag“, „Das Treffen findet in der Aula statt“)
  if (/^(?:der|die|das|unser|unsere)?\s*(?:termin|treffen|auftrag|veranstaltung|probe|konzert|beginn|start|ende)\s+(?:ist|wird|findet|soll|beginnt|startet|endet|geht)\b/.test(low) && isFactsOnly(t, today)) {
    return { kind: "angaben", text: t };
  }
  if (/\b(defekt|defekte|kaputt|kaputte|beschaedigt|reparatur|vermisst|fehlen)\b/.test(low) && /\b(geraet|geraete|was|welche|zeig|liste|ist|sind)\b/.test(low)) return { kind: "defekt" };
  const avail = /\b(?:ist|sind|haben wir|gibt es)?\s*(?:noch\s+)?(.+?)\s+(?:frei|verfuegbar|verfuegbar|da|uebrig)\b/.exec(low);
  if (avail && /\b(frei|verfuegbar|verfuegbar|uebrig)\b/.test(low)) {
    const q = avail[1].replace(/^(welche|wie viele|wieviele|ist|sind|haben wir|gibt es|noch|der|die|das|unsere?)\s+/g, "").replace(/\b(am|um|fuer|fuer|heute|morgen|uebermorgen).*$/, "").trim();
    if (q.length >= 2) return { kind: "verfuegbar", query: q, range: findDate(t, today) ? findRange(t, today) : null };
  }
  if (/\b(aufgaben|to-?dos?)\b/.test(low)) return { kind: "aufgaben" };
  if (/\b(auftraege|auftraege|veranstaltungen)\b/.test(low)) return { kind: "auftraege", range: findRange(t, today) };
  if (/\b(termine?|kalender|was steht an|was ist los|was haben wir)\b/.test(low)) return { kind: "termine", range: findRange(t, today) };
  const where = /^(?:wo\s+(?:ist|sind|liegt|liegen|finde ich)\s+(?:der|die|das|unser|unsere)?\s*)(.+?)\??$/.exec(low) || /^(?:such(?:e)?|finde)\s+(?:das\s+|den\s+|die\s+|ein\s+|eine\s+)?(?:geraet|geraete)\s+(.+)$/.exec(low);
  if (where) return { kind: "geraet_suchen", query: where[1].trim() };
  const orig = t.toLowerCase().replace(/[?!.]+$/, "");
  const look = /^(?:was steht|was stand|steht)\s+(?:in|im|bei)\s+(?:der|dem|den)?\s*(.+)\s+(?:über|ueber|zu|zum|zur|von)\s+(.+)$/.exec(orig)
    || /^(?:suche?|finde|zeig)\s+(?:mir\s+)?(?:in\s+(?:den\s+)?(?:anleitungen|aufträgen|auftraegen|dokumenten)\s+)?(?:nach\s+)?(.+)$/.exec(orig)
    || /^(?:was war|was gab es|welche probleme gab es)\s+(?:beim?|bei der|im|in der)\s+(.+)$/.exec(orig);
  if (look) {
    const raw = look[2] ? `${look[2]} ${look[1]}` : look[1];
    const query = raw.split(/\s+/).filter((w) => !SEARCH_FILLER.has(w)).join(" ").trim();
    if (query.length >= 2) return { kind: "suchen", query };
  }
  // Reine Angaben („um 18 Uhr“, „Ort ist die Aula“, „Name: Frühlingskonzert“) – werden im Chat gesammelt
  if (!/\?\s*$/.test(t) && isFactsOnly(t, today)) return { kind: "angaben", text: t };
  return { kind: "unbekannt" };
}

/** Zeitangaben aus „erinnere mich morgen um 8 an die Kabel“ */
export function parseReminder(text: string, today: string): { date: string | null; time: string | null; title: string; audience: "ich" | "alle" | "team" } {
  const t = norm(text);
  const date = findDate(t, today);
  const time = findTime(t);
  const about = /\ban\s+(?:den|die|das)?\s*(.+?)$/i.exec(t.replace(date?.match ?? "", "").replace(time?.match ?? "", ""));
  const title = (about?.[1] ?? t).replace(/^(mich|uns|alle)\s+/i, "").replace(/\s+(um|am)\s*$/i, "").trim();
  return {
    date: date?.date ?? null, time: time?.start ?? null, title: title.slice(0, 160) || "Erinnerung",
    audience: /^(erinnere|erinner)\s+alle\b/i.test(t) ? "alle" : /^(erinnere|erinner)\s+uns\b/i.test(t) ? "team" : "ich",
  };
}

/** Grundform für den Abgleich von Gerätenamen (Mikrofone → mikrofon). */
export function stem(word: string): string {
  return word.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "")
    .replace(/(innen|ern|en|er|e|n|s)$/, "");
}

/** Bewertet, wie gut ein Gerätename zu einer Anfrage passt (0 = gar nicht). */
export function matchScore(query: string, name: string): number {
  const base = (w: string) => w.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[^a-z0-9]/g, "");
  const q = query.split(/[\s\-/(),]+/).map(base).filter((w) => w.length >= 2);
  const n = name.split(/[\s\-/(),]+/).map(base).filter(Boolean);
  if (!q.length) return 0;
  let hits = 0;
  for (const w of q) {
    const st = stem(w);
    if (n.some((x) => x === w || x === st || stem(x) === st || (st.length >= 4 && x.includes(st)) || (x.length >= 4 && st.startsWith(x)))) hits++;
  }
  return hits / q.length;
}


// ---------------- Gedächtnis innerhalb eines Chats ----------------

/** Alles, was für einen Auftrag oder Termin bisher gesagt wurde. */
export interface Facts {
  kind: CreateKind | null;
  eventKind: string | null;
  title: string | null;
  date: string | null;
  start: string | null;
  end: string | null;
  location: string | null;
  forAll: boolean;
  needs: { qty: number; name: string }[];
  peopleText: string;
}

export function emptyFacts(): Facts {
  return { kind: null, eventKind: null, title: null, date: null, start: null, end: null, location: null, forAll: false, needs: [], peopleText: "" };
}

/** Angaben aus einer einzelnen Nachricht (nur was wirklich darin steht). */
export function extractFacts(text: string, today: string): Partial<Facts> {
  const t = norm(text).replace(new RegExp(CONTEXT_CREATE.source, "gi"), " ").replace(/\s+/g, " ").trim();
  const f = fold(t);
  const out: Partial<Facts> = {};
  const date = findDate(t, today);
  if (date) out.date = date.date;
  const time = findTime(t);
  if (time) { out.start = time.start; out.end = time.end; }
  const loc = findLocation(t);
  if (loc) out.location = loc;
  const title = findTitle(t);
  if (title) out.title = title;
  const needs = findNeeds(t);
  if (needs.length) out.needs = needs;
  const people = findPeopleText(t);
  if (people) out.peopleText = people;
  if (/\b(fuer alle|an alle|alle mitglieder|ganzer ak|ganze ak)\b/.test(f) && !people) out.forAll = true;
  const isOrder = ORDER_WORDS.test(f);
  const ev = EVENT_WORDS.find(([re]) => re.test(f));
  if (isOrder) out.kind = "auftrag";
  else if (ev) { out.kind = "termin"; out.eventKind = ev[2]; if (!out.title) out.title = ev[1]; }
  if (isOrder && !out.title) {
    const w = ORDER_WORDS.exec(f)!;
    if (!/^(auftrag|veranstaltung)$/i.test(w[1])) out.title = titleCase(w[1]);
  }
  return out;
}

/** Enthält die Nachricht verwertbare Angaben (und sonst keinen Befehl)? */
export function isFactsOnly(text: string, today: string): boolean {
  const x = extractFacts(text, today);
  return Boolean(x.date || x.start || x.location || x.title || x.needs?.length || x.peopleText || x.forAll);
}

/** Spätere Angaben überschreiben frühere; Geräte und Personen werden ergänzt. */
export function mergeFacts(base: Facts, add: Partial<Facts>): Facts {
  const out: Facts = { ...base, needs: [...base.needs] };
  for (const k of ["kind", "eventKind", "title", "date", "location"] as const) {
    if (add[k]) (out[k] as unknown) = add[k];
  }
  if (add.start) { out.start = add.start; out.end = add.end ?? null; }
  if (add.forAll) out.forAll = true;
  if (add.peopleText) { out.peopleText = out.peopleText ? `${out.peopleText}, ${add.peopleText}` : add.peopleText; out.forAll = false; }
  for (const n of add.needs ?? []) {
    const i = out.needs.findIndex((x) => fold(x.name) === fold(n.name));
    if (i >= 0) out.needs[i] = n; else out.needs.push(n);
  }
  return out;
}

/** Alle Angaben aus den bisherigen Nachrichten eines Chats (älteste zuerst). */
export function factsFromMessages(messages: string[], today: string): Facts {
  return messages.reduce((acc, m) => mergeFacts(acc, extractFacts(m, today)), emptyFacts());
}


// ---------------- Weitere Befehle: Hilfsfunktionen ----------------

/** Artikel, Füllwörter und Datumsangaben am Rand eines Namens entfernen. */
export function cleanName(s: string): string {
  return s
    .replace(/\b(?:am|um|bis|ab)\s+.*$/, "")
    .replace(/^(?:der|die|das|den|dem|unser(?:e|en|em)?|ein(?:e|en|em)?|mein(?:e|en|em)?)\s+/, "")
    .replace(/[?!.]+$/, "")
    .trim();
}

/** „Neue Aufgabe: Kabel aufrollen für Mia bis Freitag 16 Uhr“ */
export function parseTask(text: string, today: string): { title: string | null; peopleText: string; due: { date: string | null; time: string | null } } {
  const t = norm(text);
  const quoted = /[„"“»']([^"“”«']{2,120})["“”«']/.exec(t);
  let title: string | null = quoted ? quoted[1].trim() : null;
  if (!title) {
    const m = /(?:aufgabe|to-?do)\s*:?\s*(?:an(?:legen)?\s*:?\s*)?(.+)$/i.exec(t);
    if (m) title = m[1].split(/\s+(?:für|fuer|bis|zum|zur|am|an)\s+/i)[0].replace(/^(?:an|anlegen|erstellen)\s*:?\s*/i, "").trim() || null;
  }
  if (title && title.length < 2) title = null;
  const who = /\b(?:für|fuer|an)\s+((?:[A-ZÄÖÜ][\wäöüß-]+)(?:\s+(?:und|,)\s*[A-ZÄÖÜ][\wäöüß-]+|\s+[A-ZÄÖÜ][\wäöüß-]+)*)/.exec(t);
  const dueText = /\bbis\s+(.+)$/i.exec(t)?.[1] ?? "";
  const d = dueText ? findDate(dueText, today) : null;
  const tm = dueText ? findTime(dueText) : null;
  return { title, peopleText: who ? who[1] : "", due: { date: d?.date ?? null, time: tm?.start ?? null } };
}

/** „Ich nehme 2 Funkmikros bis Montag“ / „Mischpult ausleihen“ */
export function parseLoan(text: string, today: string): { qty: number; name: string; due: string | null } {
  const t = norm(text);
  const due = /\bbis\s+(.+)$/i.exec(t)?.[1];
  const core = t.replace(/\bbis\s+.+$/i, "")
    .replace(/^(?:ich\s+)?(?:nehme|leihe|borge|hole)\s+(?:mir\s+)?/i, "")
    .replace(/\b(?:aus|mit)\b\s*$/i, "")
    .replace(/\b(?:ausleihen|leih(?:e)? mir)\b/gi, "")
    .replace(/^(?:bitte\s+|ich\s+(?:möchte|moechte|will)\s+)/i, "")
    .trim();
  const q = /^(\d{1,3})\s*x?\s+(.+)$/i.exec(core) || new RegExp(`^(${Object.keys(NUMBER_WORDS).join("|")})\\s+(.+)$`, "i").exec(core);
  const qty = q ? (/^\d/.test(q[1]) ? Number(q[1]) : NUMBER_WORDS[q[1].toLowerCase()]) : 1;
  const name = cleanName(fold(q ? q[2] : core));
  return { qty, name, due: due ? findDate(due, today)?.date ?? null : null };
}

/** „Mischpult zurückgegeben“, „Ich gebe die Funkmikros zurück“ */
export function parseReturn(text: string): string {
  return cleanName(fold(text)
    .replace(/\b(?:ich\s+)?(?:habe|hab|gebe|bringe)\b/g, "")
    .replace(/\b(?:zurueckgegeben|zurueckgebracht|abgegeben|zurueckgeben|zurueckbringen|zurueck|wieder)\b/g, "")
    .replace(/\s+/g, " ").trim());
}

/** „Der Beamer im Raum 12 ist kaputt, Lampe flackert“ → Gerätename + Notiz */
export function parseDefect(text: string): { name: string; note: string } {
  const f = fold(text);
  const m = /^(.+?)\s+(?:ist|sind|wurde|wurden|scheint|funktioniert|funktionieren|geht|gehen)\b/.exec(f);
  const raw = m ? m[1] : f;
  const name = cleanName(raw.replace(/\s+(?:im|in der|in|auf der|auf dem)\s+(?:raum|aula|halle|zimmer|lager)\b.*$/, ""));
  return { name, note: norm(text).slice(0, 300) };
}

/** „Verschieb das Frühlingskonzert auf 19 Uhr / auf den 20.3. um 18 Uhr“ */
export function parseReschedule(text: string, today: string): { name: string; date: string | null; time: string | null } {
  const t = norm(text);
  const m = /^(?:bitte\s+)?(?:verschieb(?:e)?|verleg(?:e)?)\s+(.+?)\s+(?:auf|nach)\s+(.+)$/i.exec(t);
  if (!m) return { name: "", date: null, time: null };
  return { name: cleanName(fold(m[1])), date: findDate(m[2], today)?.date ?? null, time: findTime(m[2])?.start ?? null };
}
