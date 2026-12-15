/* eslint-disable @typescript-eslint/no-require-imports -- eigenständiges Node-Skript */
// Browsertest AK Info mit eigenem Schlüssel auf dem Gerät (Haupt-KI) und festen Befehlen als Ersatz.
// Google Gemini wird nachgestellt (kein echter Schlüssel nötig).
const { chromium } = require('playwright');
const BASE = process.env.E2E_BASE || 'http://localhost:3000';
const KEY = 'AQ.test-schluessel-nur-fuer-den-browsertest-1234';
const results = [];
const check = (n, c) => results.push((c ? 'OK   ' : 'FAIL ') + n);
const visible = (loc, t = 20000) => loc.first().waitFor({ timeout: t }).then(() => true).catch(() => false);

async function login(p, email) {
  await p.goto(BASE + '/anmelden');
  await p.getByLabel('E-Mail-Adresse').fill(email);
  await p.getByLabel('Passwort').fill('Testpasswort123');
  await p.getByRole('button', { name: 'Anmelden' }).click();
  await p.waitForURL(BASE + '/');
  await p.waitForLoadState('networkidle');
}
async function ask(p, text) {
  const before = await p.locator('.ai-msg--assistant, .ai-proposal').count();
  await p.locator('#ai-input').fill(text);
  await p.getByRole('button', { name: 'Senden', exact: true }).click();
  await p.waitForFunction((n) => document.querySelectorAll('.ai-msg--assistant, .ai-proposal').length > n && !document.querySelector('.ai-typing'), before, { timeout: 40000 });
  return (await p.locator('.ai-msg--assistant').last().textContent()) || '';
}

(async () => {
  const b = await chromium.launch();
  const errors = [];
  const ctx = await b.newContext({ viewport: { width: 1280, height: 950 }, locale: 'de-DE', timezoneId: 'Europe/Berlin' });
  const p = await ctx.newPage();
  p.on('console', (m) => { if (m.type() === 'error' && !/429|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  p.on('pageerror', (e) => errors.push(e.message));

  // Der Schlüssel darf nie an den AK-Server gehen
  let keyLeaked = false;
  p.on('request', (r) => { if (r.url().startsWith(BASE) && ((r.postData() || '').includes(KEY) || r.url().includes(KEY))) keyLeaked = true; });

  // Google Gemini nachstellen
  const google = { requests: [], fail: false };
  await p.route('https://generativelanguage.googleapis.com/**', async (route) => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (req.headers()['x-goog-api-key'] !== KEY) return route.fulfill({ status: 400, headers: cors, body: JSON.stringify({ error: { message: 'API key not valid' } }) });
    if (req.url().includes('/models?')) return route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ models: [{ name: 'models/gemini-4-flash-lite', supportedGenerationMethods: ['generateContent'] }] }) });
    const body = JSON.parse(req.postData() || '{}');
    google.requests.push(body);
    if (google.fail) return route.fulfill({ status: 429, headers: cors, body: JSON.stringify({ error: { message: 'Resource has been exhausted (Testlimit)' } }) });
    const last = body.contents.at(-1).parts.map((x) => x.text).join(' ');
    let text = 'OK';
    if (/Witz/.test(last)) text = 'Warum nehmen Techniker Leitern mit ins Konzert? Für die hohen Töne!';
    if (/Frühlingskonzert/.test(last)) text = 'BEFEHL: Lege einen Auftrag Frühlingskonzert am 20.3. um 18 Uhr in der Aula an';
    return route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] }) });
  });

  await login(p, 'e2e-admin@test.invalid');
  await p.goto(BASE + '/ki');

  // 1) Ohne Schlüssel: feste Befehle antworten, mit Hinweis
  let a = await ask(p, 'Welche Geräte sind defekt?');
  check('Ohne Schlüssel: Hinweis auf feste Befehle', a.includes('Ohne eigenen KI-Schlüssel antworte ich mit den festen Befehlen'));
  check('Ohne Schlüssel: Befehl beantwortet', /defekt|Gute Nachricht|Aufmerksamkeit|Geräte/.test(a));
  check('Chip zeigt feste Befehle', await visible(p.locator('.ai-chip', { hasText: 'Feste Befehle' })));

  // 2) Schlüssel eintragen und testen
  await p.getByRole('button', { name: 'Schlüssel' }).click();
  await p.getByLabel('API-Schlüssel').fill('falsch-123');
  check('Unbekannter Schlüssel erkannt', await visible(p.getByText('Anbieter nicht erkannt')));
  await p.getByLabel('API-Schlüssel').fill(KEY);
  check('Gemini am Schlüssel erkannt', await visible(p.getByText('Erkannt: Google Gemini')));
  await p.getByRole('button', { name: 'Speichern & testen' }).click();
  check('Verbindung klappt', await visible(p.getByText(/Verbindung klappt \(Google Gemini, Modell gemini-4-flash-lite\)/)));
  check('Schlüssel nur maskiert angezeigt', !(await p.locator('.ai-keypanel').textContent()).includes(KEY));
  await p.getByRole('button', { name: 'Schließen' }).click();
  check('Chip zeigt Gemini', await visible(p.locator('.ai-chip', { hasText: 'KI: Google Gemini' })));

  // 3) Freie Frage → KI mit App-Wissen
  a = await ask(p, 'Erzähl mir einen Witz über Technik');
  check('KI beantwortet freie Frage', a.includes('hohen Töne'));
  const sys = google.requests.at(-1)?.systemInstruction?.parts?.[0]?.text || '';
  check('KI bekommt Lagebild und Befehlsregeln', sys.includes('AKTUELLE DATEN AUS DER APP') && sys.includes('BEFEHL:') && sys.includes('Adam'));

  // 4) KI formuliert App-Befehl → Vorschlag mit Bestätigung
  await ask(p, 'Mach bitte das Frühlingskonzert am 20. März um 18 Uhr in der Aula fest');
  check('KI-Befehl wird angezeigt', await visible(p.getByText('🤖 → Befehl: Lege einen Auftrag Frühlingskonzert')));
  const prop = p.locator('.ai-proposal').last();
  check('Vorschlag aus festem Befehl', /Frühlingskonzert/.test(await prop.textContent()) && /Aula/.test(await prop.textContent()));
  await prop.getByRole('button', { name: 'Ablehnen' }).click();

  // 5) Anbieter-Fehler → feste Befehle übernehmen
  google.fail = true;
  a = await ask(p, 'Welche Termine haben wir nächste Woche?');
  check('Fehler beim Anbieter: Ersatz durch feste Befehle', a.includes('konnte nicht antworten') && a.includes('Die festen Befehle haben übernommen'));
  check('Ersatz beantwortet die Frage', /Termin|nächste Woche|keine/i.test(a));

  // 6) Verlauf gespeichert, Schlüssel nie beim Server
  await p.reload();
  await p.getByRole('button', { name: 'Verlauf' }).click();
  check('Gespräch im Verlauf', await visible(p.locator('.ai-history .ai-link').first()));
  check('Schlüssel ging nie an den AK-Server', !keyLeaked);

  // 7) Schlüssel löschen
  await p.getByRole('button', { name: 'Schlüssel' }).click();
  await p.getByRole('button', { name: 'Schlüssel löschen' }).click();
  check('Schlüssel gelöscht', await visible(p.getByText(/Schlüssel gelöscht/)));

  check('Keine Konsolenfehler', errors.length === 0);
  console.log(results.join('\n'));
  if (errors.length) console.log('Fehler:', errors);
  await b.close();
})().catch((e) => { console.log(results.join('\n')); console.error('ABBRUCH:', e.message); process.exit(1); });
