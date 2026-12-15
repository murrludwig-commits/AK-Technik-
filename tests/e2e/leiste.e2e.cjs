/* eslint-disable @typescript-eslint/no-require-imports */
// Browsertest der unteren Leiste: Schnellmenü (gedrückt halten), Wischen, Seitenübergänge.
const { chromium, devices } = require('playwright');
const BASE = process.env.E2E_BASE || 'http://localhost:3000';
const SHOTS = process.env.E2E_SHOTS || '.';
const results = [];
const check = (n, c) => results.push((c ? 'OK   ' : 'FAIL ') + n);
const visible = (loc) => loc.first().waitFor({ timeout: 8000 }).then(() => true).catch(() => false);
const BAR = 'nav[aria-label="Hauptnavigation"]';

async function login(p, email) {
  await p.goto(BASE + '/anmelden');
  await p.getByLabel('E-Mail-Adresse').fill(email);
  await p.getByLabel('Passwort').fill('Testpasswort123');
  await p.getByRole('button', { name: 'Anmelden' }).click();
  await p.waitForURL(BASE + '/');
  await p.waitForLoadState('networkidle');
}
async function hold(p, sel, ms = 650) {
  const box = await p.locator(sel).boundingBox();
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await p.mouse.down();
  await p.waitForTimeout(ms);
  await p.mouse.up();
}

(async () => {
  const b = await chromium.launch();
  const errors = [];
  const ctx = await b.newContext({ ...devices['iPhone 13'], locale: 'de-DE', timezoneId: 'Europe/Berlin' });
  const p = await ctx.newPage();
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  p.on('pageerror', (e) => errors.push(e.message));
  // Seitenübergänge mitschneiden: React ruft document.startViewTransition mit Übergangstypen auf.
  await p.addInitScript(() => {
    window.__vt = [];
    const orig = document.startViewTransition?.bind(document);
    if (orig) document.startViewTransition = (arg) => { window.__vt.push((arg && arg.types) || []); return orig(arg); };
  });
  await login(p, 'e2e-owner@test.invalid');

  // --- Schnellmenü per Gedrückthalten
  await hold(p, `${BAR} [data-tab="inventar"]`);
  const menu = p.getByRole('menu', { name: 'Schnellmenü Inventar' });
  check('Gedrückt halten öffnet Schnellmenü', await visible(menu));
  check('Seite wurde dabei nicht gewechselt', new URL(p.url()).pathname === '/');
  const items = (await menu.locator('a').allTextContents()).map((t) => t.trim());
  check('Menü: Inventar öffnen, Scannen, Gerät hinzufügen', ['Inventar öffnen', 'Scannen', 'Gerät hinzufügen'].every((x) => items.includes(x)));
  check('Andere Symbole abgedunkelt', await p.locator(`${BAR}.is-dimmed`).count() === 1);
  await p.waitForTimeout(400);
  await p.screenshot({ path: `${SHOTS}/leiste-schnellmenue.png` });
  await p.keyboard.press('Escape');
  await p.waitForTimeout(80);
  check('Schließen spielt Ausblend-Animation', await p.locator('#schnellmenue.is-closing').count() === 1);
  check('Menü danach weg', await p.locator('#schnellmenue').waitFor({ state: 'detached', timeout: 2000 }).then(() => true).catch(() => false));

  // Aktion aus dem Menü
  await hold(p, `${BAR} [data-tab="inventar"]`);
  await p.getByRole('menuitem', { name: 'Scannen' }).click();
  check('Menüaktion öffnet Seite', await p.waitForURL(/\/inventar\/scan$/, { timeout: 8000 }).then(() => true).catch(() => false));

  // --- Zuletzt geöffnet (der zentrale AK-Technik-Chat existiert immer)
  await p.goto(BASE + '/chat');
  await p.waitForLoadState('networkidle');
  const first = p.locator('#inhalt a[href^="/chat/"]').first();
  const href = await first.getAttribute('href');
  await first.click();
  await p.waitForURL(BASE + href);
  const title = (await p.locator('#inhalt h1:visible').first().textContent()).trim();
  await p.waitForTimeout(1300);
  await hold(p, `${BAR} [data-tab="chat"]`);
  const cmenu = p.getByRole('menu', { name: 'Schnellmenü Chat' });
  await cmenu.waitFor();
  check('Zuletzt geöffneter Chat im Schnellmenü', (await cmenu.locator('a').first().textContent()).trim() === title);
  const citems = (await cmenu.locator('a').allTextContents()).map((t) => t.trim());
  check('Chat-Aktionen: Einzelchat starten, Neue Gruppe', citems.includes('Einzelchat starten') && citems.includes('Neue Gruppe'));
  await p.keyboard.press('Escape');
  await p.locator('#schnellmenue').waitFor({ state: 'detached' });

  // --- Wischen über die Leiste: Start → zwei Plätze weiter (Inventar)
  await p.goto(BASE + '/');
  await p.waitForLoadState('networkidle');
  const start = await p.locator(`${BAR} [data-tab="dashboard"]`).boundingBox();
  const slot = start.width;
  await p.mouse.move(start.x + slot / 2, start.y + start.height / 2);
  await p.mouse.down();
  for (let i = 1; i <= 10; i++) await p.mouse.move(start.x + slot / 2 + (slot * 2 * i) / 10, start.y + start.height / 2);
  check('Kapsel folgt dem Finger', await p.locator(`${BAR} .tabbar__pill.is-dragging`).count() === 1);
  await p.screenshot({ path: `${SHOTS}/leiste-wischen.png` });
  await p.mouse.up();
  check('Wischen wechselt zu Inventar', await p.waitForURL(/\/inventar$/, { timeout: 8000 }).then(() => true).catch(() => false));
  check('Kein Schnellmenü nach dem Wischen', await p.locator('#schnellmenue').count() === 0);

  // --- Seitenübergang beim Tippen
  await p.evaluate(() => { window.__vt = []; });
  await p.locator(`${BAR} [data-tab="chat"]`).click();
  await p.waitForURL(/\/chat$/);
  await p.waitForTimeout(500);
  const vt = await p.evaluate(() => window.__vt);
  check('Seitenübergang läuft (Richtung zurück)', vt.some((t) => t.includes('tab-zurueck')));

  // --- Mehr-Blatt schließt animiert
  await p.getByRole('button', { name: 'Mehr' }).click();
  await p.locator('#mehr-blatt').waitFor();
  await p.locator('.sheet-backdrop').click({ position: { x: 20, y: 60 } });
  await p.waitForTimeout(60);
  check('Mehr-Blatt sinkt animiert weg', await p.locator('#mehr-blatt.is-closing').count() === 1);
  check('Mehr-Blatt danach weg', await p.locator('#mehr-blatt').waitFor({ state: 'detached', timeout: 2000 }).then(() => true).catch(() => false));

  check('Kein seitlicher Überlauf', !(await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
  check('Keine Konsolenfehler', errors.length === 0);
  console.log(results.join('\n'));
  if (errors.length) console.log('Fehler:', errors);
  await b.close();
})().catch((e) => { console.log(results.join('\n')); console.error('ABBRUCH:', e.message); process.exit(1); });
