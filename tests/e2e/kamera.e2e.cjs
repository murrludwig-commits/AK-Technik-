/* eslint-disable @typescript-eslint/no-require-imports -- eigenständiges Node-Skript */
const { chromium } = require('playwright');
const BASE = process.env.E2E_BASE || 'http://localhost:3000';
(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + (process.env.E2E_OUT || '.') + '/qr.y4m'] });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, permissions: ['camera'] });
  const p = await ctx.newPage();
  await p.goto(BASE + '/anmelden');
  await p.getByLabel('E-Mail-Adresse').fill('e2e-mitglied@test.invalid');
  await p.getByLabel('Passwort').fill('Testpasswort123');
  await p.getByRole('button', { name: 'Anmelden' }).click();
  await p.waitForURL(BASE + '/');
  await p.goto(BASE + '/inventar/scan');
  await p.getByRole('button', { name: 'Kamera starten' }).click();
  try {
    await p.waitForURL(new RegExp('/inventar/' + process.env.E2E_ITEM_ID + '$'), { timeout: 20000 });
    console.log('OK   Kamera-Scan (simulierte Kamera) öffnet das Gerät');
  } catch {
    console.log('FAIL Kamera-Scan; Status:', await p.locator('[role=status]').allTextContents());
    await p.screenshot({ path: '' + (process.env.E2E_OUT || '.') + '/kamera-fail.png' });
  }
  // Mehrfachscan
  await p.goto(BASE + '/inventar/scan');
  await p.getByLabel(/Mehrfachscan/).check();
  await p.getByRole('button', { name: 'Kamera starten' }).click();
  const ok = await p.getByRole('heading', { name: 'Erfasst (1)' }).waitFor({ timeout: 20000 }).then(() => true).catch(() => false);
  console.log((ok ? 'OK  ' : 'FAIL') + ' Mehrfachscan erfasst das Gerät');
  await p.screenshot({ path: '' + (process.env.E2E_OUT || '.') + '/inv-scan.png', fullPage: true });
  await b.close();
})();
