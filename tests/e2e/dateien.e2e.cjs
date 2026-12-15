/* eslint-disable @typescript-eslint/no-require-imports -- eigenständiges Node-Skript */
const { chromium } = require('playwright');
const BASE = process.env.E2E_BASE || 'http://localhost:3000';
const SHOT = process.env.E2E_SHOT || 'dateien.png';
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
const txt = (name, body) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(body) });
// 1×1-PNG
const png = { name: 'buehne.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') };
async function upload(p, files) {
  await p.locator('.dropzone input[type=file]').first().setInputFiles(files);
  await p.waitForFunction((n) => document.querySelectorAll('.upload-list .chip--ok, .upload-list .chip--error').length >= n, files.length, { timeout: 30000 });
}
(async () => {
  const b = await chromium.launch();
  const errors = [];
  const opts = { viewport: { width: 1280, height: 950 }, locale: 'de-DE', timezoneId: 'Europe/Berlin' };

  // --- Mitglied: private Dateien
  let ctx = await b.newContext(opts);
  let p = await ctx.newPage();
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await login(p, 'e2e-mitglied@test.invalid');
  check('Dateien im Menü', (await p.locator('nav[aria-label="Hauptnavigation"] a').allTextContents()).some((t) => t.startsWith('Dateien')));
  await p.goto(BASE + '/dateien?bereich=privat');
  await upload(p, [txt('Kabelliste.txt', 'XLR 10 m: 6 Stück\nKlinke: 4 Stück'), png]);
  check('Zwei Dateien hochgeladen', (await p.locator('.upload-list .chip--ok').count()) === 2);
  check('In „Meine Dateien“ gelistet', await visible(p.getByRole('link', { name: 'Kabelliste.txt' })) && await visible(p.getByRole('link', { name: 'buehne.png' })));
  check('Speicheranzeige zählt', await visible(p.getByText(/Meine privaten Dateien: .*von 50 MB/)));
  await upload(p, [{ name: 'riesig.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(11 * 1024 * 1024, 1) }]);
  check('11 MB werden abgelehnt', await visible(p.locator('.upload-list .chip--error', { hasText: '10 MB' })));

  await p.getByRole('link', { name: 'Kabelliste.txt' }).click();
  await p.waitForURL(/\/dateien\/datei\//);
  const fileUrl = p.url();
  check('Text-Vorschau', await visible(p.locator('.preview pre', { hasText: 'XLR 10 m' })));
  check('QR-Code vorhanden', await visible(p.getByRole('img', { name: /QR-Code für Kabelliste/ })));
  await p.getByLabel('Name', { exact: true }).fill('Kabelliste Aula.txt');
  await p.getByLabel('Schlagwörter (mit Komma getrennt)').fill('Ton, Aula');
  await p.getByRole('button', { name: 'Speichern', exact: true }).click();
  check('Umbenannt mit Schlagwörtern', await visible(p.getByText('Gespeichert.')) && await visible(p.locator('.tag', { hasText: 'aula' })));
  await p.goto(fileUrl);
  await upload(p, [txt('Kabelliste v2.txt', 'XLR 10 m: 8 Stück')]);
  check('Neue Version hochgeladen', (await p.locator('.upload-list .chip--ok').count()) === 1);
  await p.reload();
  check('Neue Version aktiv', await visible(p.locator('.preview pre', { hasText: '8 Stück' })) && await visible(p.getByText(/Version 2 .*\(aktuell\)/)));
  await p.locator('li', { hasText: 'Version 1' }).getByRole('button', { name: 'Wiederherstellen' }).click();
  await p.waitForTimeout(1500); await p.reload();
  check('Ältere Version wiederhergestellt', await visible(p.locator('.preview pre', { hasText: '6 Stück' })));
  await p.getByLabel('Mit wem?').selectOption({ label: 'Adam Admin' });
  await p.getByRole('button', { name: 'Freigeben', exact: true }).click();
  check('Mit Admin geteilt', await visible(p.getByText('Freigegeben.')));
  await p.getByRole('button', { name: 'Kopie anlegen' }).click();
  check('Kopie angelegt', await visible(p.getByText('Kopie angelegt.'), 20000));
  await p.getByRole('button', { name: 'In den Papierkorb' }).click();
  await p.waitForURL(/\/dateien/);
  await p.goto(BASE + '/dateien?bereich=papierkorb');
  check('Kopie im Papierkorb', await visible(p.getByRole('link', { name: /Kopie/ })));
  await p.locator('li', { hasText: 'Kopie' }).getByRole('button', { name: 'Endgültig löschen' }).click();
  check('Endgültig gelöscht', await visible(p.getByText('Endgültig gelöscht.')) && !(await p.getByRole('link', { name: /Kopie/ }).count()));
  await p.goto(BASE + '/dateien?bereich=privat');
  await p.getByLabel('Name', { exact: true }).fill('Projekt Sommerfest');
  await p.getByRole('button', { name: 'Ordner anlegen' }).click();
  check('Ordner angelegt', await visible(p.getByRole('link', { name: 'Projekt Sommerfest' })));
  await p.goto(BASE + '/dateien?q=aula');
  check('Suche nach Schlagwort', await visible(p.getByRole('link', { name: 'Kabelliste Aula.txt' })));
  await p.screenshot({ path: SHOT, fullPage: false });
  await ctx.close();

  // --- Admin: geteilte Datei, gemeinsamer Ordner, Anhang am Auftrag
  ctx = await b.newContext(opts);
  p = await ctx.newPage();
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await login(p, 'e2e-admin@test.invalid');
  await p.goto(BASE + '/dateien?bereich=privat');
  check('Admin sieht private Dateien anderer nicht', !(await p.getByRole('link', { name: 'Kabelliste Aula.txt' }).count()));
  await p.goto(BASE + '/dateien?bereich=geteilt');
  check('Admin sieht geteilte Datei', await visible(p.getByRole('link', { name: 'Kabelliste Aula.txt' })));
  await p.goto(fileUrl);
  check('Admin: Lesen ja, Bearbeiten nein', await visible(p.locator('.preview pre')) && !(await p.getByRole('button', { name: 'In den Papierkorb' }).count()));
  await p.goto(BASE + '/dateien?bereich=gemeinsam');
  await p.getByLabel('Name', { exact: true }).fill('Anleitungen');
  await p.getByRole('button', { name: 'Ordner anlegen' }).click();
  await p.getByRole('link', { name: 'Anleitungen' }).click();
  await p.getByRole('heading', { name: 'Anleitungen', exact: true }).waitFor();
  await upload(p, [txt('X32 Kurzanleitung.txt', 'Phantomspeisung mit P48')]);
  check('Datei im gemeinsamen Ordner', await visible(p.getByRole('link', { name: 'X32 Kurzanleitung.txt' })));
  check('Gesamtspeicher für Admin sichtbar', await visible(p.getByText(/Ganzer AK/)));
  // Auftrag per AK Info anlegen, dann anhängen
  await p.goto(BASE + '/ki');
  await p.locator('#ai-input').fill('Lege einen Auftrag Dateitest am 20.3. um 18 Uhr in der Aula an');
  await p.getByRole('button', { name: 'Senden', exact: true }).click();
  await p.locator('.ai-proposal').getByRole('button', { name: 'Bestätigen' }).click();
  await p.locator('.ai-proposal').getByRole('link', { name: 'Öffnen' }).click();
  await p.waitForURL(/\/auftraege\//);
  await upload(p, [png]);
  check('Foto am Auftrag angehängt', await visible(p.locator('section', { hasText: 'Dateien und Fotos' }).getByRole('link', { name: 'buehne.png' })));
  await ctx.close();

  // --- Mitglied sieht gemeinsamen Ordner und Auftragsanhang
  ctx = await b.newContext(opts);
  p = await ctx.newPage();
  await login(p, 'e2e-mitglied@test.invalid');
  await p.goto(BASE + '/dateien?bereich=gemeinsam');
  await p.getByRole('link', { name: 'Anleitungen' }).click();
  check('Mitglied sieht gemeinsame Datei', await visible(p.getByRole('link', { name: 'X32 Kurzanleitung.txt' })));
  await p.getByRole('link', { name: 'X32 Kurzanleitung.txt' }).click();
  check('… darf sie aber nicht ändern', !(await p.getByRole('button', { name: 'In den Papierkorb' }).count()));
  await ctx.close();

  await b.close();
  const relevant = errors.filter((e) => !/favicon/.test(e));
  check('Keine Konsolenfehler', relevant.length === 0);
  console.log(results.join('\n'));
  if (relevant.length) console.log(relevant.slice(0, 5).join('\n'));
  process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
})().catch((e) => { console.log(results.join('\n')); console.error('ABBRUCH:', e.message); process.exit(1); });
