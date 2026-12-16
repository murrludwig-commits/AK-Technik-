/**
 * Tonlage von AK Info im Befehlsmodus:
 * - Schüler/innen: locker, mit ein paar Emojis
 * - Lehrer/innen: freundlich und ausführlicher (mit Hinweis zum nächsten Schritt)
 * - sonst: kurz und knapp (wie formuliert)
 */
export type Tone = "locker" | "ausfuehrlich" | "knapp";

export function toneFor(personType: string | null | undefined): Tone {
  return personType === "schueler" ? "locker" : personType === "lehrer" ? "ausfuehrlich" : "knapp";
}

const LOCKER: [RegExp, string][] = [
  [/^Notiert\. /, "Notiert ✍️ "],
  [/^Ich habe Folgendes verstanden\. Soll ich es so anlegen\?/, "Alles klar 👍 So würde ich's anlegen – passt das?"],
  [/^Soll ich /, "👉 Soll ich "],
  [/^Dafür brauche ich noch /, "Fast geschafft 😊 Mir fehlt noch "],
  [/^Dafür fehlt dir das Recht/, "Sorry 🙈 Dafür fehlt dir das Recht"],
  [/^Ich finde kein/, "Hmm 🤔 Ich finde kein"],
  [/^Gute Nachricht:/, "🎉 Gute Nachricht:"],
  [/^Du hast gerade nichts ausgeliehen\./, "Du hast gerade nichts ausgeliehen 👌"],
  [/^Du hast gerade ausgeliehen:/, "📦 Du hast gerade ausgeliehen:"],
  [/^Ausgeliehen:/, "📦 Ausgeliehen:"],
  [/^Welche[sr]? /, "🤔 Welche "],
];

const AUSFUEHRLICH: [RegExp, string][] = [
  [/^Notiert\. /, "Danke, das habe ich notiert. "],
  [/^Ich habe Folgendes verstanden\. Soll ich es so anlegen\?/, "Ich habe die Angaben so zusammengefasst. Bitte prüfe den Vorschlag unten und tippe auf „Bestätigen“ – danach werden alle Beteiligten automatisch benachrichtigt und die Erinnerungen geplant."],
  [/^Dafür brauche ich noch /, "Gern – damit ich das vorbereiten kann, brauche ich noch "],
  [/^Dafür fehlt dir das Recht/, "Leider fehlt dir dafür das Recht"],
  [/^Ich finde kein/, "Leider finde ich kein"],
];

export function applyTone(text: string, tone: Tone): string {
  if (tone === "knapp" || !text) return text;
  const rules = tone === "locker" ? LOCKER : AUSFUEHRLICH;
  for (const [re, rep] of rules) {
    if (re.test(text)) return text.replace(re, rep);
  }
  return text;
}
