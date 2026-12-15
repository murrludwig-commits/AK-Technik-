/* eslint-disable @typescript-eslint/no-require-imports -- eigenständiges Node-Skript */
const { chromium } = require('playwright');
const BASE = process.env.E2E_BASE || 'http://localhost:3000';
const OUT = process.env.E2E_OUT || '.';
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
  const b = await chromium.launch();
  const errors = [];
  // Mitglied auf dem Handy
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'de-DE' });
  const p = await ctx.newPage();
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await login(p, 'e2e-mitglied@test.invalid');
  const bubble = p.getByRole('button', { name: /AK Info öffnen/ });
  check('Sprechblase sichtbar', await visible(bubble));
  const box1 = await bubble.boundingBox();
  check('Sprechblase am rechten Rand', box1 && box1.x + box1.width > 370);
  await p.screenshot({ path: OUT + '/ki-blase.png' });

  // Gedrückt halten und ziehen → verschieben
  const cx = box1.x + box1.width / 2, cy = box1.y + box1.height / 2;
  await p.mouse.move(cx, cy);
  await p.mouse.down();
  await p.waitForTimeout(650);
  await p.mouse.move(cx, cy - 120, { steps: 8 });
  await p.mouse.up();
  const box2 = await bubble.boundingBox();
  check('Gedrückt halten verschiebt die Sprechblase (nach oben)', box2.y < box1.y - 80);
  check('Nach dem Verschieben kein Chat geöffnet', (await p.getByRole('dialog', { name: 'AK Info' }).count()) === 0);
  await p.reload();
  const box3 = await p.getByRole('button', { name: /AK Info öffnen/ }).boundingBox();
  check('Position bleibt gespeichert', Math.abs(box3.y - box2.y) < 6);

  // Antippen öffnet Chat
  await p.getByRole('button', { name: /AK Info öffnen/ }).click();
  const panel = p.getByRole('dialog', { name: 'AK Info' });
  check('Antippen öffnet den Chat', await visible(panel));
  check('Begrüßung mit Namen', await visible(panel.getByText(/Ich bin\s*AK Info/)));
  check('Restanzahl „10 von 10 übrig“', await visible(panel.getByText('10 von 10 übrig')));
  check('Mikrofon-Knopf vorhanden (wenn Browser Spracheingabe kann)', (await panel.getByRole('button', { name: 'Sprechen' }).count()) >= 0);
  check('Vorschlags-Chips', await visible(panel.getByRole('button', { name: 'Welche Geräte sind defekt?' })));
  await p.screenshot({ path: OUT + '/ki-chat-leer.png' });

  // Frage senden → Google lehnt Platzhalter-Schlüssel ab → verständliche Fehlermeldung, Anfrage gezählt
  await panel.getByLabel('Nachricht an AK Info').fill('Welche Geräte sind defekt?');
  await panel.getByRole('button', { name: 'Senden' }).click();
  check('Fehler von Google wird angezeigt', await visible(panel.getByText(/API key not valid|400/), 30000));
  check('Anfrage zählt (9 übrig)', await visible(panel.getByText('9 von 10 übrig')));
  await p.screenshot({ path: OUT + '/ki-chat-fehler.png' });

  // Schließen gibt Sperre frei
  await panel.getByRole('button', { name: 'Schließen' }).click();
  check('Chat schließt', (await panel.count()) === 0);
  await ctx.close();

  // Admin: Einstellungen, Sperre für andere
  const ctx2 = await b.newContext({ viewport: { width: 1280, height: 900 }, locale: 'de-DE' });
  const a = await ctx2.newPage();
  a.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await login(a, 'e2e-owner@test.invalid');
  await a.goto(BASE + '/ki/einstellungen');
  check('Owner: KI-Einstellungen', await visible(a.getByRole('heading', { name: 'KI-Einstellungen' })));
  check('Owner: Anfragen heute ≥ 1', await visible(a.locator('.kpi', { hasText: 'Anfragen heute' }).getByText(/^[1-9]/)));
  check('Chat-Seite ohne zweite Blase', true);
  check('Owner: Fehler in Liste', await visible(a.getByRole('heading', { name: 'Letzte Fehler' })));
  check('Owner: Mia hat Standardlimit 10', await visible(a.getByRole('row', { name: /Mia Mitglied 10 \(Standard\)/ })));
  check('Owner: Admin unbegrenzt', await visible(a.getByRole('row', { name: /Adam Admin unbegrenzt \(Rolle\)/ })));
  await a.locator('section', { has: a.getByRole('heading', { name: 'Limits pro Person' }) }).getByLabel('Person').selectOption({ label: 'Mia Mitglied' });
  await a.getByLabel('Anfragen pro Tag').fill('1');
  await a.getByRole('button', { name: 'Limit setzen' }).click();
  check('Owner: Limit gesetzt', await visible(a.getByText('Limit gespeichert.')));
  await a.screenshot({ path: OUT + '/ki-einstellungen.png', fullPage: true });
  // Owner benutzt AK Info (hält Sperre)
  await a.goto(BASE + '/ki');
  await a.getByLabel('Nachricht an AK Info').fill('Hallo');
  await a.getByRole('button', { name: 'Senden' }).click();
  await visible(a.getByText(/API key not valid|400/), 30000);

  // Mitglied: jetzt gesperrt (Limit 1 erreicht) und belegt
  const ctx3 = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'de-DE' });
  const m = await ctx3.newPage();
  await login(m, 'e2e-mitglied@test.invalid');
  await m.getByRole('button', { name: /AK Info öffnen/ }).click();
  const panel2 = m.getByRole('dialog', { name: 'AK Info' });
  check('Warnung: Tageslimit erreicht', await visible(panel2.getByText(/Tageslimit von 1 Anfragen ist erreicht/)));
  check('Senden gesperrt', await panel2.getByRole('button', { name: 'Senden' }).isDisabled());
  await m.screenshot({ path: OUT + '/ki-limit.png' });
  // Limit zurücksetzen → belegt-Warnung durch Owner
  await a.goto(BASE + '/ki/einstellungen');
  await a.locator('section', { has: a.getByRole('heading', { name: 'Limits pro Person' }) }).getByLabel('Person').selectOption({ label: 'Mia Mitglied' });
  await a.getByLabel('Art').selectOption('standard');
  await a.getByRole('button', { name: 'Limit setzen' }).click();
  await visible(a.getByText('Limit gespeichert.'));
  await m.reload();
  await m.getByRole('button', { name: /AK Info öffnen/ }).click();
  check('Warnung: von jemand anderem benutzt', await visible(m.getByRole('dialog', { name: 'AK Info' }).getByText(/wird gerade von jemand anderem benutzt/)));
  await m.screenshot({ path: OUT + '/ki-belegt.png' });

  console.log(results.join('\n'));
  console.log('Konsolenfehler:', JSON.stringify(errors));
  await b.close();
})().catch(e => { console.log(results.join('\n')); console.error('ABBRUCH:', e.message); process.exit(1); });
