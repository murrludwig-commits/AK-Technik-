/* eslint-disable @typescript-eslint/no-require-imports -- eigenständiges Node-Skript */
// Browsertest Vorlagen (Phase 6 Teil 2): anlegen, Auftrag daraus, Vorlage aus Auftrag, Freigabe,
// Favoriten, Export, Versionen, Archiv, Nachricht senden, AK-Info-Befehl.
const { chromium } = require('playwright');
const { navNames } = require('./nav.cjs');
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
  await p.waitForLoadState('networkidle');
}
async function ask(p, text) {
  const before = await p.locator('.ai-msg--assistant, .ai-proposal').count();
  await p.locator('#ai-input').fill(text);
  await p.getByRole('button', { name: 'Senden', exact: true }).click();
  await p.waitForFunction((n) => document.querySelectorAll('.ai-msg--assistant, .ai-proposal').length > n && !document.querySelector('.ai-typing'), before, { timeout: 30000 });
  return (await p.locator('.ai-msg--assistant').last().textContent()) || '';
}
const heading = (p, name) => p.locator('#inhalt h1:visible', { hasText: name });

(async () => {
  const b = await chromium.launch();
  const errors = [];
  const opts = { viewport: { width: 1280, height: 950 }, locale: 'de-DE', timezoneId: 'Europe/Berlin', acceptDownloads: true };
  const newPage = async (email) => {
    const ctx = await b.newContext(opts);
    const p = await ctx.newPage();
    p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    p.on('pageerror', (e) => errors.push(e.message));
    await login(p, email);
    return p;
  };

  // --- Owner: Befehlsmodus für AK Info einschalten
  let p = await newPage('e2e-owner@test.invalid');
  await p.goto(BASE + '/ki/einstellungen');
  await p.getByLabel(/Befehlsmodus – ohne KI-Schlüssel/).check();
  await p.getByRole('button', { name: 'Betriebsart speichern' }).click();
  await visible(p.getByText(/arbeitet im Befehlsmodus/));
  await p.context().close();

  // --- Admin: Auftragsvorlage anlegen (gemeinsam, sofort freigegeben)
  p = await newPage('e2e-admin@test.invalid');
  check('Vorlagen im Menü', (await navNames(p)).includes('Vorlagen'));
  await p.goto(BASE + '/vorlagen');
  check('Leere Bibliothek erklärt', await visible(p.getByText('Keine Vorlagen in dieser Ansicht.')));
  await p.getByRole('link', { name: '+ Neue Vorlage' }).click();
  await heading(p, 'Welche Art von Vorlage?').waitFor();
  await p.getByRole('link', { name: 'Auftragsvorlage' }).click();
  await heading(p, 'Neue Auftragsvorlage').waitFor();
  await p.getByLabel('Name', { exact: true }).fill('Schulkonzert');
  await p.getByLabel('Alle im AK (gemeinsame Bibliothek)').check();
  await p.getByLabel('Ort', { exact: true }).fill('Aula');
  await p.getByLabel('Übliche Beginnzeit').fill('18:00');
  await p.getByLabel('Dauer (Minuten)').fill('150');
  await p.getByLabel('Aufbau vorher (Minuten)').fill('60');
  await p.getByLabel('Beschreibung', { exact: true }).fill('Konzert der Musikklassen');
  await p.getByLabel('Checkliste – ein Punkt pro Zeile').fill('- Mikrofone testen\n- Bühne kehren\n\n');
  await p.getByRole('button', { name: 'Vorlage anlegen' }).click();
  check('Vorlage gespeichert', await visible(p.getByText('Vorlage gespeichert.')));
  await heading(p, 'Schulkonzert').waitFor();
  const tplUrl = p.url().split('?')[0];
  check('Admin-Vorlage sofort freigegeben', await visible(p.locator('.chip', { hasText: 'Freigegeben' })));
  check('Vorschau zeigt Eckdaten', await visible(p.getByText('Dauer: 2 Std. 30 Min.')) && await visible(p.getByText('Aufbau: 1 Std. vorher')));
  check('Vorschau zeigt Checkliste ohne Aufzählungszeichen', (await p.locator('.tpl-preview li').allTextContents()).join('|') === 'Mikrofone testen|Bühne kehren');

  // Export
  let dl = p.waitForEvent('download');
  await p.getByRole('button', { name: 'Word' }).click();
  check('Word-Export', (await dl).suggestedFilename() === 'Schulkonzert.doc');
  dl = p.waitForEvent('download');
  await p.getByRole('button', { name: 'Text', exact: true }).click();
  const txt = await dl;
  const fs = require('fs');
  const content = fs.readFileSync(await txt.path(), 'utf8');
  check('Text-Export mit Kästchen', txt.suggestedFilename() === 'Schulkonzert.txt' && content.includes('[ ] Mikrofone testen'));

  // Auftrag aus Vorlage
  await p.getByRole('button', { name: 'Auftrag anlegen' }).click();
  check('Auftrag aus Vorlage angelegt', await visible(p.getByText(/Auftrag aus der Vorlage angelegt/)));
  await heading(p, 'Schulkonzert').waitFor();
  const orderUrl = p.url().split('?')[0];
  check('Auftrag: Ort aus Vorlage', await visible(p.getByText('Aula')));
  check('Auftrag: Checkliste übernommen', await visible(p.getByText('Mikrofone testen')) && await visible(p.getByText('Bühne kehren')));
  check('Auftrag: Verlauf nennt Vorlage', await visible(p.getByText(/Aus Vorlage „Schulkonzert“ \(Version 1\) angelegt/)));

  // Vorlage aus Auftrag
  await p.getByLabel('Name der Vorlage').fill('Konzert aus Auftrag');
  await p.getByRole('button', { name: 'Vorlage erstellen' }).click();
  check('Vorlage aus Auftrag erstellt', await visible(p.getByText(/Vorlage aus dem Auftrag erstellt/)));
  await heading(p, 'Konzert aus Auftrag').waitFor();
  check('Vorlage aus Auftrag übernimmt Zeit', await visible(p.getByText('Beginn: 18:00 Uhr')) && await visible(p.getByText('Dauer: 2 Std. 30 Min.')));

  // Checklisten-Vorlage + in Auftrag übernehmen
  await p.goto(BASE + '/vorlagen/neu');
  await p.getByRole('link', { name: 'Checkliste', exact: true }).click();
  await heading(p, 'Neue Checkliste').waitFor();
  await p.getByLabel('Name', { exact: true }).fill('Abbau');
  await p.getByLabel('Alle im AK (gemeinsame Bibliothek)').check();
  await p.getByLabel('Checkliste – ein Punkt pro Zeile').fill('Kabel aufrollen\nLicht aus');
  await p.getByRole('button', { name: 'Vorlage anlegen' }).click();
  await heading(p, 'Abbau').waitFor();
  await p.goto(orderUrl);
  await heading(p, 'Schulkonzert').waitFor();
  await p.getByLabel('Checkliste aus Vorlage').selectOption({ label: 'Abbau (2 Punkte)' });
  await p.getByRole('button', { name: 'Aus Vorlage übernehmen' }).click();
  check('Checkliste aus Vorlage in Auftrag', await visible(p.getByText('2 Checklistenpunkte übernommen.')));
  await p.goto(orderUrl);
  check('Auftrag hat jetzt 4 Punkte', await visible(p.getByText('Kabel aufrollen')) && await visible(p.getByText('(0/4)')));

  // Nachrichtenvorlage → Chat
  await p.goto(BASE + '/vorlagen/neu');
  await p.getByRole('link', { name: 'Nachrichtenvorlage' }).click();
  await heading(p, 'Neue Nachrichtenvorlage').waitFor();
  await p.getByLabel('Name', { exact: true }).fill('Aufbau-Aufruf');
  await p.getByLabel('Alle im AK (gemeinsame Bibliothek)').check();
  await p.getByLabel('Nachrichtentext').fill('Wer hilft morgen beim Aufbau? Bitte melden!');
  await p.getByRole('button', { name: 'Vorlage anlegen' }).click();
  await heading(p, 'Aufbau-Aufruf').waitFor();
  await p.getByLabel('Chat', { exact: true }).selectOption({ index: 1 });
  await p.getByRole('button', { name: 'Senden', exact: true }).click();
  check('Nachricht aus Vorlage gesendet', await visible(p.getByText('Nachricht gesendet.')));

  // Version: bearbeiten → Version 2, Version 1 wiederherstellbar
  await p.goto(tplUrl);
  await p.getByRole('link', { name: 'Bearbeiten' }).click();
  await heading(p, 'Auftragsvorlage bearbeiten').waitFor();
  await p.getByLabel('Ort', { exact: true }).fill('Turnhalle');
  await p.getByRole('button', { name: 'Neue Version speichern' }).click();
  await visible(p.getByText('Vorlage gespeichert.'));
  check('Version 2', await visible(p.getByText(/Version 2 · von/)));
  check('Versionen mit Wiederherstellen', await visible(p.getByRole('button', { name: 'Wiederherstellen' })));
  await p.context().close();

  // --- Mitglied: sieht gemeinsame Vorlagen, darf nicht bearbeiten, legt private an, Favorit
  p = await newPage('e2e-mitglied@test.invalid');
  await p.goto(BASE + '/vorlagen');
  check('Mitglied sieht freigegebene Vorlage', await visible(p.getByRole('link', { name: 'Schulkonzert', exact: true })));
  await p.getByRole('link', { name: 'Schulkonzert', exact: true }).click();
  await heading(p, 'Schulkonzert').waitFor();
  check('Mitglied: kein Bearbeiten', (await p.getByRole('link', { name: 'Bearbeiten' }).count()) === 0);
  check('Mitglied: kein Auftrag anlegen (ohne Recht)', (await p.getByRole('button', { name: 'Auftrag anlegen' }).count()) === 0);
  await p.getByRole('button', { name: '☆ Merken' }).click();
  check('Favorit gesetzt', await visible(p.getByRole('button', { name: '★ Favorit' })));
  await p.goto(BASE + '/vorlagen?bereich=favoriten');
  check('Favoriten-Filter', await visible(p.getByRole('link', { name: 'Schulkonzert', exact: true })) && (await p.locator('.tpl-card').count()) === 1);
  await p.goto(BASE + '/vorlagen/neu');
  await p.getByRole('link', { name: 'Protokollvorlage' }).click();
  await heading(p, 'Neue Protokollvorlage').waitFor();
  check('Mitglied: nur privat möglich', (await p.getByLabel('Alle im AK (gemeinsame Bibliothek)').count()) === 0);
  await p.getByLabel('Name', { exact: true }).fill('Mein Protokoll');
  await p.getByLabel('Text', { exact: true }).fill('Datum:\nAnwesend:');
  await p.getByRole('button', { name: 'Vorlage anlegen' }).click();
  check('Private Vorlage angelegt', await visible(p.getByText('Vorlage gespeichert.')));
  check('Private Vorlage ist privat', await visible(p.locator('.chip', { hasText: 'Privat' })));
  await p.context().close();

  // --- Admin: AK-Info-Befehl „aus Vorlage“, dann archivieren
  p = await newPage('e2e-admin@test.invalid');
  await p.goto(BASE + '/ki');
  const a = await ask(p, 'Lege einen Auftrag aus Vorlage Schulkonzert am 20.3. an, dabei sind Mia');
  const prop = p.locator('.ai-proposal').last();
  const summary = (await prop.textContent()) || '';
  check('AK Info versteht Vorlage', a.includes('Soll ich den Auftrag so anlegen') && summary.includes('Schulkonzert') && /20\.03\./.test(summary) && summary.includes('Uhrzeit aus der Vorlage'));
  check('AK Info erkennt Person', summary.includes('Mia Mitglied'));
  await prop.getByRole('button', { name: 'Bestätigen' }).click();
  check('AK Info legt Auftrag aus Vorlage an', await visible(p.getByText(/Auftrag aus der Vorlage „Schulkonzert“ angelegt/), 30000));
  const unknown = await ask(p, 'Lege einen Auftrag aus Vorlage Weltraumshow am 20.3. an');
  check('AK Info: unbekannte Vorlage erklärt', unknown.includes('keine freigegebene Auftragsvorlage „Weltraumshow“'));

  await p.goto(tplUrl);
  await heading(p, 'Schulkonzert').waitFor();
  await p.getByRole('button', { name: 'Archivieren' }).click();
  check('Archiviert', await visible(p.getByText('Vorlage archiviert.')));
  await p.goto(BASE + '/vorlagen?bereich=archiv');
  check('Im Archiv sichtbar', await visible(p.getByRole('link', { name: 'Schulkonzert', exact: true })));

  check('Keine Konsolenfehler', errors.length === 0);
  console.log(results.join('\n'));
  if (errors.length) console.log('Fehler:', errors);
  await b.close();
})().catch((e) => { console.log(results.join('\n')); console.error('ABBRUCH:', e.message); process.exit(1); });
