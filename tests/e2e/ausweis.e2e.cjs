/* eslint-disable @typescript-eslint/no-require-imports -- eigenständiges Node-Skript */
const { chromium } = require('playwright');
const fs = require('fs');
const { execSync } = require('child_process');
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
  const errors = [];
  // 1) Mitglied: Foto hochladen, Ausweis anzeigen
  let b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  let p = await ctx.newPage();
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await login(p, 'e2e-mitglied@test.invalid');
  check('Mitglied: Menüpunkt „Ausweis“', (await p.locator('nav[aria-label="Hauptnavigation"] a').allTextContents()).includes('Ausweis'));
  await p.goto(BASE + '/profil');
  await p.getByLabel('Foto auswählen').setInputFiles(OUT + '/gesicht.jpg');
  await p.getByRole('button', { name: 'Foto speichern' }).click();
  check('Profilfoto hochgeladen', await visible(p.getByText('Profilfoto gespeichert.')));
  await p.locator('nav[aria-label="Hauptnavigation"]').getByRole('link', { name: 'Ausweis' }).click();
  await p.waitForURL(BASE + '/ausweis');
  check('Ausweis zeigt Name', await visible(p.getByText('Mia Mitglied')));
  check('Ausweis zeigt Foto', await visible(p.getByAltText('Profilfoto von Mia Mitglied')));
  check('Ausweis zeigt Gültigkeit 31.07.', await visible(p.getByText(/31\.07\.20\d\d/)));
  const qrImg = p.getByAltText('QR-Code des Ausweises zur Prüfung');
  check('QR-Code erzeugt', await visible(qrImg));
  check('Countdown sichtbar', await visible(p.getByText(/noch \d+ s gültig/)));
  check('Mitglied: kein „Ausweise prüfen“', (await p.getByRole('link', { name: 'Ausweise prüfen' }).count()) === 0);
  await p.screenshot({ path: OUT + '/ausweis-handy.png' });
  const dataUrl = await qrImg.getAttribute('src');
  fs.writeFileSync(OUT + '/ausweis-qr.png', Buffer.from(dataUrl.split(',')[1], 'base64'));
  await p.goto(BASE + '/ausweis/pruefen');
  check('Mitglied: Prüfen gesperrt', await visible(p.getByRole('heading', { name: 'Kein Zugriff' })));
  await b.close();

  // 2) Admin scannt mit (simulierter) Kamera
  execSync(`ffmpeg -loglevel error -y -loop 1 -i ${OUT}/ausweis-qr.png -vf "format=rgb24,scale=360:360,pad=640:480:140:60:white,format=yuv420p" -t 6 -r 15 ${OUT}/ausweis.y4m`);
  b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${OUT}/ausweis.y4m`] });
  const ctx2 = await b.newContext({ viewport: { width: 1280, height: 900 }, permissions: ['camera'] });
  p = await ctx2.newPage();
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await login(p, 'e2e-admin@test.invalid');
  await p.goto(BASE + '/ausweis');
  await p.getByRole('link', { name: 'Ausweise prüfen' }).click();
  await p.getByRole('button', { name: 'Kamera starten' }).click();
  await p.waitForURL(/\/ausweis\/pruefen\/[0-9a-f]{32}$/, { timeout: 20000 }).catch(() => {});
  const resultUrl = p.url();
  check('Admin: Scan öffnet Prüfergebnis', /\/ausweis\/pruefen\/[0-9a-f]{32}$/.test(resultUrl));
  check('Ergebnis: Ausweis gültig', await visible(p.getByText('Ausweis gültig')));
  check('Ergebnis: Name und Foto', await visible(p.getByText('Mia Mitglied')) && await visible(p.getByAltText('Profilfoto von Mia Mitglied')));
  await p.screenshot({ path: OUT + '/ausweis-pruefung.png', fullPage: true });
  fs.writeFileSync(OUT + '/ausweis-url.txt', resultUrl);
  await b.close();
  console.log(results.join('\n'));
  console.log('Konsolenfehler:', JSON.stringify(errors));
})().catch(e => { console.log(results.join('\n')); console.error('ABBRUCH:', e.message); process.exit(1); });
