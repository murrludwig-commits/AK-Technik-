/* eslint-disable @typescript-eslint/no-require-imports -- eigenständiges Node-Skript */
const { chromium } = require('playwright');
const BASE = process.env.E2E_BASE || 'http://localhost:3000';
const OUT = process.env.E2E_OUT || '.';
const results = [];
const check = (name, cond) => results.push((cond ? 'OK   ' : 'FAIL ') + name);
const visible = (loc) => loc.first().waitFor({ timeout: 10000 }).then(() => true).catch(() => false);

async function login(page, email) {
  await page.goto(BASE + '/anmelden');
  await page.getByLabel('E-Mail-Adresse').fill(email);
  await page.getByLabel('Passwort').fill('Testpasswort123');
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await page.waitForURL(BASE + '/', { timeout: 15000 });
}
async function submitIn(scope, button, okText) {
  await scope.getByRole('button', { name: button }).click();
  return visible(scope.page().getByText(okText));
}

(async () => {
  const b = await chromium.launch();
  const errors = [];
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  let p = await ctx.newPage();
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await login(p, 'e2e-admin@test.invalid');
  check('Admin: Inventar in Navigation', (await p.locator('nav[aria-label="Hauptnavigation"] a').allTextContents()).includes('Inventar'));

  // Lagerorte
  await p.goto(BASE + '/inventar/stammdaten');
  const orte = p.locator('section', { has: p.getByRole('heading', { name: 'Lagerorte' }) });
  await orte.getByLabel('Name').fill('Technikraum');
  check('Lagerort anlegen', await submitIn(orte, 'Lagerort anlegen', 'Lagerort „Technikraum“ angelegt.'));
  await p.reload();
  await orte.getByLabel('Name').fill('Regal A');
  await orte.getByLabel('Art').selectOption('regal');
  await orte.getByLabel('Liegt in (optional)').selectOption({ label: 'Technikraum' });
  check('Unterort anlegen', await submitIn(orte, 'Lagerort anlegen', 'Lagerort „Regal A“ angelegt.'));

  // Gerät anlegen mit Foto
  await p.goto(BASE + '/inventar/neu');
  await p.getByLabel('Name', { exact: true }).fill('Funkmikrofon Handsender');
  await p.getByLabel('Kategorie').selectOption({ label: 'Mikrofone' });
  await p.getByLabel('Lagerort').selectOption({ label: 'Technikraum › Regal A' });
  await p.getByLabel('Hersteller').fill('Beispielhersteller');
  await p.getByLabel('Aktueller Wert (€, je Stück)').fill('149,90');
  await p.getByLabel('Foto').setInputFiles(OUT + '/testfoto.png');
  await p.getByRole('button', { name: 'Gerät anlegen' }).click();
  await p.waitForURL(/\/inventar\/[0-9a-f-]{36}$/, { timeout: 20000 });
  const itemUrl = p.url();
  check('Gerät angelegt, Detailseite offen', await visible(p.getByRole('heading', { name: 'Funkmikrofon Handsender' })));
  check('Inventarnummer vergeben', await visible(p.getByText(/INV-\d{5}/)));
  check('Foto wird angezeigt', await visible(p.getByAltText('Foto: Funkmikrofon Handsender')));
  check('QR-Code vorhanden', await visible(p.getByRole('img', { name: /QR-Code für/ })));

  // Ausleihen an Mitglied
  const leihe = p.locator('section', { has: p.getByRole('heading', { name: 'Ausleihen', exact: true }) }).first();
  await leihe.getByLabel('An Mitglied').selectOption({ label: 'Mia Mitglied' });
  check('Ausleihe speichern + Bestätigung', await submitIn(leihe, 'Ausleihe speichern', 'Ausleihe gespeichert.'));
  await p.reload();
  check('Ausleihe in Liste', await visible(p.getByText('Mia Mitglied')));

  // Reservieren + Konflikt
  const res = p.locator('section', { has: p.getByRole('heading', { name: 'Reservieren' }) });
  await res.getByLabel('Von').fill('2027-03-10T14:00');
  await res.getByLabel('Bis').fill('2027-03-10T22:00');
  await res.getByLabel('Zweck').fill('Frühlingskonzert');
  check('Reservierung speichern', await submitIn(res, 'Reservieren', 'Reservierung gespeichert.'));
  await p.reload();
  await res.getByLabel('Von').fill('2027-03-10T20:00');
  await res.getByLabel('Bis').fill('2027-03-10T23:00');
  await res.getByLabel('Zweck').fill('Party');
  check('Konflikt erkannt', await submitIn(res, 'Reservieren', /Konflikt/));
  check('Reservierung mit deutscher Uhrzeit angezeigt', await visible(p.getByText(/10\.03\.27, 14:00 – 10\.03\.27, 22:00/)));

  // Zurückgeben mit Zustand
  await p.reload();
  const liste = p.locator('section', { has: p.getByRole('heading', { name: 'Ausleihen' }) }).last();
  await liste.getByLabel('Zustand bei Rückgabe').selectOption('gebraucht');
  check('Rückgabe speichern + Bestätigung', await submitIn(liste, 'Zurückgeben', 'Rückgabe gespeichert.'));
  await p.reload();
  check('Zustand nach Rückgabe „Gebraucht“', await visible(p.locator('header').getByText('Gebraucht')));
  check('Verlauf enthält Einträge', (await p.locator('section:has(h2:text("Verlauf")) li').count()) >= 5);
  await p.screenshot({ path: OUT + '/inv-detail.png', fullPage: true });

  // Kennung auflösen (QR-Ziel)
  const inv = (await p.getByText(/INV-\d{5}/).first().textContent()).match(/INV-\d{5}/)[0];
  await p.goto(BASE + '/inventar/scan');
  await p.getByLabel('Inventarnummer oder Code eingeben').fill(inv);
  await p.getByRole('button', { name: 'Öffnen' }).click();
  await p.waitForURL(itemUrl, { timeout: 15000 });
  check('Scan-Seite: Inventarnummer öffnet Gerät', true);

  // Übersicht + Export
  await p.goto(BASE + '/inventar');
  check('Liste zeigt Gerät', await visible(p.getByRole('link', { name: 'Funkmikrofon Handsender' })));
  check('Kennzahl Inventarwert 149,90 €', await visible(p.getByText(/149,90\s€/)));
  await p.screenshot({ path: OUT + '/inv-liste.png', fullPage: false });
  const [download] = await Promise.all([p.waitForEvent('download'), p.getByRole('link', { name: 'Export (Excel/CSV)' }).click()]);
  const csv = require('fs').readFileSync(await download.path(), 'utf8');
  check('CSV-Export enthält Gerät', csv.includes('Funkmikrofon Handsender') && csv.includes(inv) && csv.startsWith('﻿'));
  await p.goto(BASE + '/inventar/etiketten?alle=1');
  check('Etikettenbogen', await visible(p.getByText(inv)));

  // Mitglied: nur lesen
  const ctx2 = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  p = await ctx2.newPage();
  await login(p, 'e2e-mitglied@test.invalid');
  await p.goto(BASE + '/inventar');
  check('Mitglied sieht Inventar', await visible(p.getByRole('link', { name: 'Funkmikrofon Handsender' })));
  check('Mitglied: kein „Gerät hinzufügen“', (await p.getByRole('link', { name: '+ Gerät hinzufügen' }).count()) === 0);
  await p.screenshot({ path: OUT + '/inv-handy.png' });
  await p.goto(itemUrl);
  await p.getByRole('heading', { name: 'Verlauf' }).waitFor();
  check('Mitglied: keine Ausleih-/Bearbeiten-Funktionen', (await p.getByRole('button', { name: 'Ausleihe speichern' }).count()) === 0 && (await p.getByRole('link', { name: 'Bearbeiten' }).count()) === 0);
  await p.goto(BASE + '/inventar/neu');
  check('Mitglied: Anlegen gesperrt', await visible(p.getByRole('heading', { name: 'Kein Zugriff' })));

  console.log(results.join('\n'));
  console.log('Konsolenfehler:', JSON.stringify(errors));
  await b.close();
})().catch(e => { console.log(results.join('\n')); console.error('ABBRUCH:', e.message); process.exit(1); });
