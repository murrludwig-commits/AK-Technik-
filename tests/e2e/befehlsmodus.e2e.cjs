/* eslint-disable @typescript-eslint/no-require-imports -- eigenständiges Node-Skript */
const { chromium } = require('playwright');
const BASE = process.env.E2E_BASE || 'http://localhost:3000';
const results = [];
const check = (n, c) => results.push((c ? 'OK   ' : 'FAIL ') + n);
const visible = (loc, t = 15000) => loc.first().waitFor({ timeout: t }).then(() => true).catch(() => false);
async function login(p, email) {
  await p.goto(BASE + '/anmelden');
  await p.getByLabel('E-Mail-Adresse').fill(email);
  await p.getByLabel('Passwort').fill('Testpasswort123');
  await p.getByRole('button', { name: 'Anmelden' }).click();
  await p.waitForURL(BASE + '/');
}
async function ask(p, text) {
  const before = await p.locator('.ai-msg--assistant, .ai-proposal').count();
  await p.locator('#ai-input').fill(text);
  await p.getByRole('button', { name: 'Senden', exact: true }).click();
  await p.waitForFunction((n) => document.querySelectorAll('.ai-msg--assistant, .ai-proposal').length > n && !document.querySelector('.ai-typing'), before, { timeout: 30000 });
  return (await p.locator('.ai-msg--assistant').last().textContent()) || '';
}
(async () => {
  const b = await chromium.launch();
  const errors = [];
  const opts = { viewport: { width: 1280, height: 950 }, locale: 'de-DE', timezoneId: 'Europe/Berlin' };

  // --- Owner: Befehlsmodus, Signalpult-Code, Anleitung hochladen
  let ctx = await b.newContext(opts);
  let p = await ctx.newPage();
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await login(p, 'e2e-owner@test.invalid');
  await p.goto(BASE + '/ki/einstellungen');
  await p.getByLabel(/Befehlsmodus – ohne KI-Schlüssel/).check();
  await p.getByLabel('Signalpult-Fernbedienungs-Code (optional)').fill('abcdefghij12-4711');
  await p.getByRole('button', { name: 'Betriebsart speichern' }).click();
  check('Befehlsmodus gespeichert', await visible(p.getByText(/arbeitet im Befehlsmodus/)));
  await p.locator('#kn-file').setInputFiles({ name: 'mischpult.txt', mimeType: 'text/plain', buffer: Buffer.from('Anleitung Mischpult X32\nKapitel 3: Die Phantomspeisung (48 Volt) wird mit dem Schalter P48 eingeschaltet. Dynamische Mikrofone brauchen sie nicht.') });
  await p.locator('#kn-title').fill('Anleitung Mischpult X32');
  await p.getByRole('button', { name: 'Hochladen' }).click();
  check('Anleitung hochgeladen und durchsuchbar', await visible(p.getByText(/Anleitung Mischpult X32“ gespeichert/), 30000));
  await ctx.close();

  // --- Admin: Befehle im Vollbild-Chat
  ctx = await b.newContext(opts);
  p = await ctx.newPage();
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  // ntfy.sh nachstellen: Signalpult-Zustand liefern, Befehle mitschneiden
  const ntfyPosts = [];
  await p.route('https://ntfy.sh/**', async (route) => {
    const req = route.request();
    if (req.method() === 'GET') {
      const state = { v: 1, t: Date.now(), phase: 'idle', label: '', playing: '', tiles: [['g1', 'Gong', '#f00'], ['a1', 'Applaus', '#0f0']] };
      return route.fulfill({ status: 200, body: JSON.stringify({ event: 'message', message: JSON.stringify(state) }) + '\n', headers: { 'access-control-allow-origin': '*' } });
    }
    ntfyPosts.push(req.postData());
    return route.fulfill({ status: 200, body: '{}', headers: { 'access-control-allow-origin': '*' } });
  });
  await login(p, 'e2e-admin@test.invalid');
  await p.goto(BASE + '/ki');
  let a = await ask(p, 'Hilfe');
  check('Hilfe zeigt Befehlsmodus', a.includes('Befehlsmodus'));

  a = await ask(p, 'Lege einen Auftrag Frühjahrskonzert am 20.3. um 18 Uhr in der Aula an, wir brauchen 2 Mikrofone und das Mischpult, dabei sind Mia');
  const prop = p.locator('.ai-proposal').last();
  const summary = (await prop.textContent()) || '';
  check('Vorschlag erkennt Titel, Datum, Ort', /Frühjahrskonzert/.test(summary) && /20\.03\./.test(summary) && /Aula/.test(summary));
  check('Vorschlag erkennt Person', summary.includes('Mia Mitglied'));
  check('Vorschlag reserviert Mikrofon', /Funkmikrofon Handsender/.test(summary));
  check('Vorschlag meldet fehlendes Gerät', /Nicht im Inventar gefunden: Mischpult/.test(summary));
  await prop.getByRole('button', { name: 'Bestätigen' }).click();
  check('Auftrag angelegt', await visible(p.getByText(/Auftrag angelegt, Beteiligte benachrichtigt, Erinnerungen geplant/), 30000));

  a = await ask(p, 'Welche Aufträge haben wir am 20.3.?');
  check('Übersicht findet neuen Auftrag', a.includes('Frühjahrskonzert'));
  a = await ask(p, 'Welche Geräte sind defekt?');
  check('Defekte Geräte beantwortet', /defekt|Aufmerksamkeit|Gute Nachricht/.test(a));
  a = await ask(p, 'Was steht in der Anleitung zum Mischpult über Phantomspeisung?');
  check('Fundstelle aus Anleitung', a.includes('«Phantomspeisung»') && a.includes('P48'));
  a = await ask(p, 'Wie wird das Wetter morgen?');
  check('Unbekanntes wird erklärt', a.includes('nicht verstanden'));

  await ask(p, 'Erinnere mich morgen um 8 an die Kabel');
  await p.locator('.ai-proposal').last().getByRole('button', { name: 'Bestätigen' }).click();
  check('Erinnerung angelegt', await visible(p.getByText('Erinnerung angelegt.'), 20000));

  a = await ask(p, 'Spiel den Gong');
  check('Signalpult: Gong gesendet', a.includes('„Gong“ wird abgespielt'));
  const sent = ntfyPosts.length ? JSON.parse(ntfyPosts[0]) : null;
  check('Signalpult: richtiges Thema und unterschriebener Befehl', !!sent && sent.topic === 'abcdefghij12c' && /"cmd":"play"/.test(JSON.parse(sent.message).p) && /"arg":"g1"/.test(JSON.parse(sent.message).p));
  a = await ask(p, 'Stopp');
  check('Signalpult: Stopp', a.includes('Alles gestoppt'));

  // Erinnerungsmenü
  await p.goto(BASE + '/erinnerungen');
  check('Erinnerungsmenü zeigt Auftrags-Erinnerungen', await visible(p.getByRole('link', { name: 'Frühjahrskonzert' })));
  check('… automatisch 1 Woche/1 Tag/1 Stunde', (await p.locator('li', { hasText: 'Frühjahrskonzert' }).count()) === 3);
  check('… und die eigene Erinnerung', await visible(p.getByText('Kabel')));
  await ctx.close();

  // --- Mitglied: Benachrichtigung und Chat-Nachricht
  ctx = await b.newContext(opts);
  p = await ctx.newPage();
  await login(p, 'e2e-mitglied@test.invalid');
  await p.goto(BASE + '/benachrichtigungen');
  check('Mitglied benachrichtigt (im Team)', await visible(p.getByText(/Du bist im Team: Frühjahrskonzert/)));
  await p.goto(BASE + '/chat');
  await p.locator('.chatlist__item', { hasText: 'Frühjahrskonzert' }).click();
  check('Termin-Nachricht im Auftragschat', await visible(p.locator('.msg', { hasText: /📅 .*Frühjahrskonzert.*Aula/ })));
  check('Push-Schalter vorhanden', await (async () => { await p.goto(BASE + '/benachrichtigungen'); return visible(p.getByRole('heading', { name: 'Push-Meldungen aufs Handy' })); })());
  await ctx.close();

  await b.close();
  const relevant = errors.filter(e => !/favicon/.test(e));
  check('Keine Konsolenfehler', relevant.length === 0);
  console.log(results.join('\n'));
  if (relevant.length) console.log(relevant.slice(0, 5).join('\n'));
  process.exit(results.some(r => r.startsWith('FAIL')) ? 1 : 0);
})().catch(e => { console.log(results.join('\n')); console.error('ABBRUCH:', e.message); process.exit(1); });
