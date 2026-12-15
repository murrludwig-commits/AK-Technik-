/* eslint-disable @typescript-eslint/no-require-imports -- eigenständiges Node-Skript */
const { chromium } = require('playwright');
const { navNames } = require('./nav.cjs');
const BASE = process.env.E2E_BASE || 'http://localhost:3000';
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
const sec = (p, name) => p.locator('section', { has: p.getByRole('heading', { name, exact: true }) });
(async () => {
  const b = await chromium.launch();
  const errors = [];
  const opts = { viewport: { width: 1280, height: 900 }, locale: 'de-DE', timezoneId: 'Europe/Berlin' };
  let ctx = await b.newContext(opts);
  let p = await ctx.newPage();
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

  // --- Admin: Team und Aufgabe anlegen
  await login(p, 'e2e-admin@test.invalid');
  const nav = await navNames(p);
  check('Aufgaben im Menü', nav.includes('Aufgaben'));
  await p.goto(BASE + '/aufgaben/teams');
  await sec(p, 'Neues Team').getByLabel('Name').fill('Licht-Team');
  await p.getByRole('button', { name: 'Team anlegen' }).click();
  check('Team angelegt', await visible(p.getByText('Team „Licht-Team“ angelegt.')));
  const lt = sec(p, 'Licht-Team');
  await lt.getByLabel('Mitglied').selectOption({ label: 'Mia Mitglied' });
  await lt.getByRole('button', { name: 'Hinzufügen' }).click();
  check('Mitglied ins Team', await visible(p.getByText('Zum Team hinzugefügt.')));

  await p.goto(BASE + '/aufgaben/neu');
  await p.getByLabel('Titel', { exact: true }).fill('Scheinwerfer prüfen');
  await p.getByLabel('Aufgabentyp', { exact: true }).selectOption({ label: 'Wartung' });
  await p.getByLabel('Priorität', { exact: true }).selectOption('hoch');
  await p.getByLabel('Frist (optional)').fill('2027-03-09T16:00');
  { const sel = p.getByLabel('Gehört zu Auftrag (optional)');
    const val = await sel.locator('option', { hasText: 'Frühlingskonzert' }).first().getAttribute('value');
    await sel.selectOption(val); }
  await p.getByLabel('Verantwortlich / Abnahme').selectOption({ label: 'Adam Admin' });
  await p.getByLabel('Team (optional)').selectOption({ label: 'Licht-Team' });
  await p.getByLabel('Offen für Freiwillige').check();
  await p.getByLabel('Höchstzahl Personen (optional)').fill('2');
  await p.getByLabel(/muss von Verantwortlichen abgenommen/).check();
  await p.getByRole('button', { name: 'Aufgabe anlegen' }).click();
  await p.waitForURL(/\/aufgaben\/[0-9a-f-]{36}\?ok=angelegt/, { timeout: 20000 });
  const taskUrl = p.url().split('?')[0];
  check('Aufgabe angelegt', await visible(p.getByText('Aufgabe angelegt.')));
  check('Frist in deutscher Zeit', await visible(p.getByText(/09\.03\.2027, 16:00/)));
  check('Verlauf: angelegt', await visible(p.getByText(/Aufgabe angelegt –/)));

  // Auftragsseite verlinkt die Aufgabe
  await p.getByRole('link', { name: /Frühlingskonzert/ }).click();
  check('Auftrag zeigt Aufgabe', await visible(sec(p, 'Aufgaben').getByRole('link', { name: 'Scheinwerfer prüfen' })));
  await ctx.close();

  // --- Mitglied: freiwillig übernehmen, arbeiten, erledigt melden
  ctx = await b.newContext(opts);
  p = await ctx.newPage();
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await login(p, 'e2e-mitglied@test.invalid');
  check('Mitglied: Aufgaben im Menü', (await navNames(p)).includes('Aufgaben'));
  await p.goto(BASE + '/aufgaben?filter=freiwillig');
  check('Mitglied: keine Neu-Schaltfläche', (await p.getByRole('link', { name: '+ Neue Aufgabe' }).count()) === 0);
  await p.getByRole('button', { name: 'Übernehmen' }).first().click();
  await p.waitForURL(/ok=uebernommen/, { timeout: 15000 }).catch(() => {});
  check('Freiwillig übernommen', await visible(p.getByText('Du hast die Aufgabe übernommen.')));
  await p.goto(taskUrl);
  check('Mitglied als freiwillig gelistet', await visible(sec(p, /Zugewiesen/).getByText('freiwillig')));
  await sec(p, 'Checkliste').getByLabel('Neuer Punkt').fill('Lampen tauschen');
  await p.getByRole('button', { name: 'Punkt hinzufügen' }).click();
  check('Checklistenpunkt', await visible(p.getByText('Punkt hinzugefügt.')));
  await sec(p, 'Checkliste').getByRole('button', { name: 'Erledigt' }).click();
  await p.waitForTimeout(1500);
  await p.reload();
  check('Checkliste setzt Fortschritt 100 %', await visible(p.getByText('100 % erledigt')));
  const zt = sec(p, 'Zeiterfassung');
  await zt.getByLabel('Stunden').fill('1');
  await zt.getByLabel('Minuten').fill('15');
  await zt.getByLabel('Notiz (optional)').fill('Aula');
  await p.getByRole('button', { name: 'Zeit erfassen' }).click();
  check('Zeit erfasst', await visible(p.getByText('Zeit erfasst.')));
  await p.getByRole('textbox', { name: 'Kommentar' }).fill('Zwei Lampen waren defekt.');
  await p.getByRole('button', { name: 'Kommentieren' }).click();
  check('Kommentar', await visible(p.getByText('Zwei Lampen waren defekt.')));
  await p.getByLabel('Status', { exact: true }).selectOption('erledigt');
  await p.getByRole('button', { name: 'Status setzen' }).click();
  await p.waitForURL(/ok=status/, { timeout: 15000 });
  check('Wartet auf Abnahme', await visible(p.getByText('Abnahme nötig')));
  check('Mitglied kann nicht abnehmen', (await p.getByRole('button', { name: 'Erledigung abnehmen' }).count()) === 0);
  await p.goto(BASE + '/');
  check('Dashboard: Meine Aufgaben-Karte', await visible(p.getByRole('heading', { name: 'Meine Aufgaben' })));
  await ctx.close();

  // --- Admin: abnehmen, Export, Kanban/Liste
  ctx = await b.newContext(opts);
  p = await ctx.newPage();
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await login(p, 'e2e-admin@test.invalid');
  await p.goto(taskUrl);
  await p.getByRole('button', { name: 'Erledigung abnehmen' }).click();
  await p.waitForURL(/ok=abgenommen/, { timeout: 15000 });
  check('Abgenommen', await visible(p.getByText('Aufgabe abgenommen.')));
  check('Zeit gesamt 1 h 15 min', await visible(p.getByText('1 h 15 min').first()));
  await p.goto(BASE + '/aufgaben?filter=erledigt&ansicht=liste');
  check('Liste: erledigte Aufgabe', await visible(p.getByRole('link', { name: 'Scheinwerfer prüfen' })));
  const [dl] = await Promise.all([p.waitForEvent('download'), p.goto(BASE + '/aufgaben/export?filter=erledigt').catch(() => {})]);
  const csv = require('fs').readFileSync(await dl.path(), 'utf8');
  check('CSV-Export enthält Aufgabe und Zeit', csv.includes('Scheinwerfer prüfen') && csv.includes(';75;'));
  await ctx.close();

  // --- Handy: Navigation passt
  ctx = await b.newContext({ ...opts, viewport: { width: 375, height: 800 } });
  p = await ctx.newPage();
  await login(p, 'e2e-owner@test.invalid');
  await p.goto(BASE + '/aufgaben?filter=alle');
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check('Handy: Navigation ohne Überlauf', !overflow);
  check('Handy: Leiste hat 4 Symbole + Mehr', (await p.locator('nav[aria-label="Hauptnavigation"] .tabbar__item').count()) === 5);
  await p.getByRole('button', { name: 'Mehr' }).click();
  check('Handy: Mehr-Blatt zeigt Profil', await visible(p.locator('#mehr-blatt').getByRole('link', { name: 'Profil' })));
  const box = await p.locator('#mehr-blatt').boundingBox();
  check('Handy: Mehr-Blatt liegt sichtbar über der Leiste', Boolean(box && box.y > 0 && box.y + box.height < 800 - 60));
  const top = await p.evaluate(() => { const r = document.querySelector('#mehr-blatt li:last-child a').getBoundingClientRect(); const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return Boolean(el && el.closest('#mehr-blatt')); });
  check('Handy: Mehr-Blatt wird nicht verdeckt', top);
  await p.getByRole('button', { name: 'Leiste anpassen' }).click();
  check('Handy: Anpassen-Knöpfe sichtbar', await p.getByRole('button', { name: 'Speichern' }).isVisible());
  const sbox = await p.getByRole('button', { name: 'Speichern' }).boundingBox();
  const sheetBox = await p.locator('#mehr-blatt').boundingBox();
  check('Handy: Speichern liegt im Blatt', Boolean(sbox && sheetBox && sbox.y + sbox.height <= sheetBox.y + sheetBox.height + 1));
  await p.waitForTimeout(800);
  await p.screenshot({ path: process.env.E2E_SHOT || 'aufgaben-handy.png', fullPage: false });

  await b.close();
  const relevant = errors.filter(e => !/favicon|Download is starting/.test(e));
  check('Keine Konsolenfehler', relevant.length === 0);
  console.log(results.join('\n'));
  if (relevant.length) console.log(relevant.slice(0, 5).join('\n'));
  process.exit(results.some(r => r.startsWith('FAIL')) ? 1 : 0);
})().catch(e => { console.log(results.join('\n')); console.error('ABBRUCH:', e.message); process.exit(1); });
