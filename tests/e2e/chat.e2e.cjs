/* eslint-disable @typescript-eslint/no-require-imports -- eigenständiges Node-Skript */
const { chromium } = require('playwright');
const BASE = process.env.E2E_BASE || 'http://localhost:3000';
const SHOT = process.env.E2E_SHOT || 'chat.png';
const results = [];
const check = (n, c) => results.push((c ? 'OK   ' : 'FAIL ') + n);
const visible = (loc, t = 12000) => loc.first().waitFor({ timeout: t }).then(() => true).catch(() => false);
async function login(p, email) {
  await p.goto(BASE + '/anmelden');
  await p.getByLabel('E-Mail-Adresse').fill(email);
  await p.getByLabel('Passwort').fill('Testpasswort123');
  await p.getByRole('button', { name: 'Anmelden' }).click();
  await p.waitForURL(BASE + '/');
}
(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const errors = [];
  const opts = { viewport: { width: 1280, height: 900 }, locale: 'de-DE', timezoneId: 'Europe/Berlin', permissions: ['microphone'] };
  const ca = await b.newContext(opts);
  const cm = await b.newContext(opts);
  const a = await ca.newPage();
  const m = await cm.newPage();
  for (const p of [a, m]) p.on('console', x => { if (x.type() === 'error') errors.push(x.text()); });
  await login(a, 'e2e-admin@test.invalid');
  await login(m, 'e2e-mitglied@test.invalid');

  check('Chat im Menü', (await a.locator('nav[aria-label="Hauptnavigation"] a').allTextContents()).some(t => t.startsWith('Chat')));

  // Zentraler Chat: beide öffnen, Admin schreibt mit Erwähnung, Mitglied sieht es live
  await a.goto(BASE + '/chat');
  check('Zentraler Chat in der Liste', await visible(a.getByRole('link', { name: /AK-Technik-Chat/ })));
  await a.getByRole('link', { name: /AK-Technik-Chat/ }).click();
  await a.waitForURL(/\/chat\/[0-9a-f-]{36}$/);
  const central = a.url();
  await m.goto(central);
  await m.waitForTimeout(2500);
  await a.getByLabel('Nachricht', { exact: true }).fill('Hallo zusammen, Probe um 16 Uhr @Mi');
  check('Erwähnungsvorschlag', await visible(a.getByRole('button', { name: '@Mia Mitglied' })));
  await a.getByRole('button', { name: '@Mia Mitglied' }).click();
  await a.getByLabel('Nachricht', { exact: true }).press('End');
  await a.getByLabel('Nachricht', { exact: true }).pressSequentially('bitte Licht mitbringen');
  await a.getByRole('button', { name: 'Senden' }).click();
  check('Eigene Nachricht erscheint', await visible(a.locator('.msg--mine', { hasText: 'Probe um 16 Uhr' })));
  check('Mitglied sieht Nachricht live', await visible(m.locator('.msg', { hasText: 'Probe um 16 Uhr' }), 25000));

  // Mitglied antwortet mit Zitat
  await m.locator('.msg', { hasText: 'Probe um 16 Uhr' }).getByRole('button', { name: 'Zitieren' }).click();
  await m.getByLabel('Nachricht', { exact: true }).fill('Bin dabei!');
  await m.getByLabel('Nachricht', { exact: true }).press('Enter');
  check('Antwort mit Zitat', await visible(m.locator('.msg--mine .msg__quote', { hasText: 'Probe um 16 Uhr' })));
  check('Admin sieht Antwort live', await visible(a.locator('.msg', { hasText: 'Bin dabei!' }), 25000));

  // Bearbeiten und Löschen
  const mine = m.locator('.msg--mine', { hasText: 'Bin dabei!' });
  await mine.getByRole('button', { name: 'Bearbeiten' }).click();
  await m.getByLabel('Nachricht', { exact: true }).fill('Bin dabei, komme 15:45!');
  await m.getByRole('button', { name: 'Speichern' }).click();
  check('Bearbeitet', await visible(m.locator('.msg--mine', { hasText: 'komme 15:45' }).getByText('bearbeitet')));
  check('Mitglied darf fremde Nachricht nicht löschen', (await m.locator('.msg:not(.msg--mine)', { hasText: 'Probe um 16 Uhr' }).getByRole('button', { name: 'Löschen' }).count()) === 0);

  // Erwähnung → Benachrichtigung beim Mitglied
  await m.goto(BASE + '/benachrichtigungen');
  check('Erwähnung als Benachrichtigung', await visible(m.getByText(/hat dich erwähnt/)));

  // Einzelchat + Datei + Ungelesen-Zähler
  await a.goto(BASE + '/chat');
  await a.getByLabel('Person').selectOption({ label: 'Mia Mitglied' });
  await a.getByRole('button', { name: 'Chat öffnen', exact: true }).click();
  await a.waitForURL(/\/chat\/[0-9a-f-]{36}$/);
  check('Einzelchat geöffnet', await visible(a.getByRole('heading', { name: 'Mia Mitglied' })));
  // Datei direkt übergeben (Name mit Umlaut wie im echten Leben)
  await a.locator('#chat-file').setInputFiles({ name: 'bühnenplan.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n') });
  await a.getByLabel('Nachricht', { exact: true }).fill('Hier der Plan');
  await a.getByRole('button', { name: 'Senden' }).click();
  check('Datei gesendet', await visible(a.locator('.msg__file', { hasText: 'bühnenplan.pdf' })));
  await m.goto(BASE + '/chat');
  check('Ungelesen-Zähler beim Mitglied', await visible(m.locator('.chatlist__item.has-unread', { hasText: 'Adam Admin' })));
  check('Zähler am Chat-Symbol', await visible(m.locator('.bottom-nav__badge')));
  await m.locator('.chatlist__item', { hasText: 'Adam Admin' }).click();
  const fileLink = m.locator('.msg__file', { hasText: 'bühnenplan.pdf' });
  check('Mitglied sieht Datei', await visible(fileLink));
  const href = await fileLink.getAttribute('href');
  const res = await m.request.get(href);
  check('Datei herunterladbar', res.ok() && (await res.body()).toString().startsWith('%PDF'));

  // Sprachnachricht (Testmikrofon des Browsers)
  await m.getByRole('button', { name: 'Sprachnachricht aufnehmen' }).click();
  await m.waitForTimeout(2500);
  await m.getByRole('button', { name: 'Aufnahme beenden und senden' }).click();
  check('Sprachnachricht gesendet', await visible(m.locator('.msg--mine audio'), 20000));

  // Gruppe
  await m.goto(BASE + '/chat');
  await m.getByLabel('Gruppenname').fill('Lichtcrew');
  await m.locator('fieldset', { hasText: 'Mitglieder' }).getByLabel('Adam Admin').check();
  await m.getByRole('button', { name: 'Gruppe anlegen' }).click();
  await m.waitForURL(/\/chat\/[0-9a-f-]{36}$/);
  check('Gruppe angelegt', await visible(m.getByRole('heading', { name: 'Lichtcrew' })));
  await m.getByLabel('Nachricht', { exact: true }).fill('Willkommen in der Lichtcrew');
  await m.getByRole('button', { name: 'Senden' }).click();
  await a.goto(BASE + '/chat');
  check('Admin sieht Gruppe', await visible(a.locator('.chatlist__item', { hasText: 'Lichtcrew' })));

  // Suche
  await a.goto(BASE + '/chat?q=Lichtcrew');
  check('Suche findet Nachricht', await visible(a.getByText('Willkommen in der Lichtcrew')));

  // Systemmitteilung
  await a.goto(BASE + '/benachrichtigungen');
  await a.getByLabel('Titel').fill('Probe verschoben');
  await a.getByRole('button', { name: 'An alle senden' }).click();
  check('Systemmitteilung gesendet', await visible(a.getByText(/Mitteilung an \d+/)));
  await m.goto(BASE + '/');
  check('Dashboard zeigt Benachrichtigung', await visible(m.getByRole('link', { name: /Probe verschoben/ })));

  // Handy-Ansicht
  const cp = await b.newContext({ ...opts, viewport: { width: 375, height: 760 } });
  const p = await cp.newPage();
  await login(p, 'e2e-mitglied@test.invalid');
  await p.goto(central);
  await p.waitForTimeout(1500);
  const composerVisible = await p.locator('.chat__composer').isVisible();
  check('Handy: Eingabefeld sichtbar', composerVisible);
  await p.screenshot({ path: SHOT });

  await b.close();
  const relevant = errors.filter(e => !/favicon|Download/.test(e));
  check('Keine Konsolenfehler', relevant.length === 0);
  console.log(results.join('\n'));
  if (relevant.length) console.log(relevant.slice(0, 5).join('\n'));
  process.exit(results.some(r => r.startsWith('FAIL')) ? 1 : 0);
})().catch(e => { console.log(results.join('\n')); console.error('ABBRUCH:', e.message); process.exit(1); });
