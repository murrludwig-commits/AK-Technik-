/* eslint-disable @typescript-eslint/no-require-imports -- eigenständiges Node-Skript */
const { chromium } = require('playwright');
const BASE = process.env.E2E_BASE || 'http://localhost:3000';
const OUT = process.env.E2E_OUT || '.';
const results = [];
const check = (n, c) => results.push((c ? 'OK   ' : 'FAIL ') + n);
const visible = (loc) => loc.first().waitFor({ timeout: 12000 }).then(() => true).catch(() => false);
async function login(p, email) {
  await p.goto(BASE + '/anmelden');
  await p.getByLabel('E-Mail-Adresse').fill(email);
  await p.getByLabel('Passwort').fill('Testpasswort123');
  await p.getByRole('button', { name: 'Anmelden' }).click();
  await p.waitForURL(BASE + '/');
}
(async () => {
  const b = await chromium.launch();
  const errors = [];
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, locale: 'de-DE', timezoneId: 'Europe/Berlin' });
  let p = await ctx.newPage();
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await login(p, 'e2e-admin@test.invalid');
  const nav = await p.locator('nav[aria-label="Hauptnavigation"] a').allTextContents();
  check('Admin: Aufträge und Kalender im Menü', nav.includes('Aufträge') && nav.includes('Kalender'));

  // Auftrag anlegen
  await p.goto(BASE + '/auftraege/neu');
  await p.getByLabel('Auftragsname').fill('Frühlingskonzert');
  await p.getByLabel('Auftragsart', { exact: true }).selectOption({ label: 'Konzert' });
  await p.getByLabel('Veranstaltungsort').fill('Aula');
  await p.getByLabel('Verantwortlich').selectOption({ label: 'Adam Admin' });
  await p.getByLabel('Beginn', { exact: true }).fill('2027-03-10T18:00');
  await p.getByLabel('Ende', { exact: true }).fill('2027-03-10T21:00');
  await p.getByLabel('Aufbau ab (optional)').fill('2027-03-10T14:00');
  await p.getByLabel('Abbau bis (optional)').fill('2027-03-10T23:00');
  await p.getByRole('button', { name: 'Auftrag anlegen' }).click();
  await p.waitForURL(/\/auftraege\/[0-9a-f-]{36}\?ok=angelegt/, { timeout: 20000 });
  const orderUrl = p.url().split('?')[0];
  check('Auftrag angelegt mit Bestätigung', await visible(p.getByText('Auftrag angelegt und in den Kalender eingetragen.')));
  check('Zeit korrekt in deutscher Zeit', await visible(p.getByText(/10\.03\.2027, 18:00 – 21:00/)));

  // Team, Gerät, Checkliste
  const team = p.locator('section', { has: p.getByRole('heading', { name: 'Team' }) });
  await team.getByLabel('Person').selectOption({ label: 'Mia Mitglied' });
  await team.getByLabel('Aufgabe (optional)').fill('Licht');
  check('Teammitglied hinzufügen', await (async () => { await team.getByRole('button', { name: 'Zum Team hinzufügen' }).click(); return visible(p.getByText('Zum Team hinzugefügt.')); })());
  await p.reload();
  const geraete = p.locator('section', { has: p.getByRole('heading', { name: 'Reservierte Geräte' }) });
  await geraete.getByLabel('Gerät aus dem Inventar').selectOption({ index: 1 });
  await geraete.getByRole('button', { name: 'Gerät reservieren' }).click();
  check('Gerät für Auftrag reserviert', await visible(p.getByText('Gerät reserviert.')));
  await p.reload();
  const cl = p.locator('section', { has: p.getByRole('heading', { name: /Checkliste/ }) });
  await cl.getByLabel('Neuer Punkt').fill('Funkfrequenzen prüfen');
  await cl.getByRole('button', { name: 'Punkt hinzufügen' }).click();
  check('Checklistenpunkt hinzugefügt', await visible(p.getByText('Punkt hinzugefügt.')));

  // Status weiter
  await p.reload();
  await p.getByRole('button', { name: 'Weiter: Offen' }).click();
  await p.waitForURL(/ok=status/);
  check('Status weitergeschaltet', await visible(p.locator('.stepper li.is-current', { hasText: 'Offen' })));
  await p.screenshot({ path: OUT + '/p3-auftrag.png', fullPage: true });

  // Zweiter Auftrag am selben Ort -> Konflikt
  await p.goto(BASE + '/auftraege/neu');
  await p.getByLabel('Auftragsname').fill('Lesung');
  await p.getByLabel('Veranstaltungsort').fill('aula');
  await p.getByLabel('Verantwortlich').selectOption({ label: 'Mia Mitglied' });
  await p.getByLabel('Beginn', { exact: true }).fill('2027-03-10T19:00');
  await p.getByLabel('Ende', { exact: true }).fill('2027-03-10T20:00');
  await p.getByRole('button', { name: 'Auftrag anlegen' }).click();
  await p.waitForURL(/ok=angelegt/, { timeout: 20000 });
  check('Konflikte angezeigt (Ort und Person)', await visible(p.getByRole('heading', { name: /Konflikte \(2\)/ })));

  // Kalender
  await p.goto(BASE + '/kalender?ansicht=monat&datum=2027-03-10');
  check('Kalender Monat zeigt Auftrag', await visible(p.locator('.cal-event', { hasText: 'Frühlingskonzert' })));
  check('Aufbau im AK-Technik-Kalender', await visible(p.locator('.cal-event', { hasText: 'Aufbau: Frühlingskonzert' })));
  await p.screenshot({ path: OUT + '/p3-kalender.png', fullPage: true });
  await p.goto(BASE + '/kalender?ansicht=woche&datum=2027-03-10');
  check('Wochenansicht', await visible(p.locator('.cal-col__head', { hasText: 'Mi 10.3.' })));
  await p.goto(BASE + '/kalender?ansicht=monat&datum=2027-03-10&kal=schuljahr');
  check('Kalender ausblenden', (await p.locator('.cal-event', { hasText: 'Frühlingskonzert' }).count()) === 0);

  // Eigener Termin mit Einladung
  await p.goto(BASE + '/kalender/neu?datum=2027-03-05');
  await p.getByLabel('Titel').fill('Teambesprechung');
  await p.getByLabel('Art').selectOption('besprechung');
  await p.getByLabel('Mia Mitglied').check();
  await p.getByRole('button', { name: 'Termin anlegen' }).click();
  await p.waitForURL(/\/kalender\/[0-9a-f-]{36}\?ok=gespeichert/, { timeout: 20000 });
  const eventUrl = p.url().split('?')[0];
  check('Termin angelegt (13:15 Uhr)', await visible(p.getByText(/5\. März 2027 um 13:15/)));
  await p.goto(BASE + '/kalender/neu?datum=2027-03-29');
  await p.getByLabel('Titel').fill('Osterferien');
  await p.getByLabel('Kalender').selectOption('schuljahr');
  await p.getByLabel('Art').selectOption('ferien');
  await p.getByLabel(/Ganztägig/).check();
  await p.getByLabel('Letzter Tag (ganztägig)').fill('2027-04-09');
  await p.getByRole('button', { name: 'Termin anlegen' }).click();
  await p.waitForURL(/ok=gespeichert/, { timeout: 20000 });
  check('Ganztägiger Zeitraum', await visible(p.getByText(/29\. März 2027 – Freitag, 9\. April 2027/)));
  await p.goto(BASE + '/kalender?ansicht=monat&datum=2027-04-01');
  check('Ferien über mehrere Tage im Monat', (await p.locator('.cal-event', { hasText: 'Osterferien' }).count()) >= 9);

  // iCal-Export
  const resp = await p.request.get(BASE + '/kalender/ical');
  const ics = await resp.text();
  check('iCal-Export', resp.status() === 200 && ics.includes('BEGIN:VCALENDAR') && ics.includes('SUMMARY:Frühlingskonzert') && ics.includes('DTSTART;VALUE=DATE:20270329'));

  // Mitglied: sieht Auftrag, sagt zu, hakt ab, darf nicht bearbeiten
  const ctx2 = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'de-DE' });
  p = await ctx2.newPage();
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await login(p, 'e2e-mitglied@test.invalid');
  await p.goto(eventUrl);
  await p.getByRole('button', { name: 'Zusagen' }).click();
  check('Mitglied sagt zu', await visible(p.getByText('Du hast zugesagt.')));
  await p.goto(orderUrl);
  check('Mitglied: kein Bearbeiten', (await p.getByRole('link', { name: 'Bearbeiten' }).count()) === 0);
  await p.getByRole('button', { name: 'Erledigt' }).first().click();
  await p.waitForTimeout(1500);
  await p.reload();
  check('Teammitglied hakt Checkliste ab', await visible(p.getByText(/erledigt von/)));
  await p.goto(BASE + '/kalender?ansicht=liste&datum=2027-03-01');
  await p.screenshot({ path: OUT + '/p3-handy.png' });
  await p.goto(BASE + '/auftraege/neu');
  check('Mitglied: Anlegen gesperrt', await visible(p.getByRole('heading', { name: 'Kein Zugriff' })));

  console.log(results.join('\n'));
  console.log('Konsolenfehler:', JSON.stringify(errors));
  await b.close();
})().catch(e => { console.log(results.join('\n')); console.error('ABBRUCH:', e.message); process.exit(1); });
