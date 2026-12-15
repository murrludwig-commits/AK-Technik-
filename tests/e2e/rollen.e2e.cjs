/* eslint-disable @typescript-eslint/no-require-imports -- eigenständiges Node-Skript */
const { chromium } = require('playwright');
const { navNames } = require('./nav.cjs');
const BASE = process.env.E2E_BASE || 'http://localhost:3000';
const OUT = process.env.E2E_OUT || '.';
const results = [];
const visible = (loc) => loc.first().waitFor({ timeout: 10000 }).then(() => true).catch(() => false);
const check = (name, cond) => { results.push((cond ? 'OK   ' : 'FAIL ') + name); };

async function login(page, email) {
  await page.goto(BASE + '/anmelden');
  await page.getByLabel('E-Mail-Adresse').fill(email);
  await page.getByLabel('Passwort').fill('Testpasswort123');
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await page.waitForURL(BASE + '/', { timeout: 15000 });
  await page.waitForLoadState('networkidle');
}
async function navLinks(page) {
  return navNames(page);
}

(async () => {
  const b = await chromium.launch();
  const errors = [];
  const newPage = async () => {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
    const p = await ctx.newPage();
    p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    return p;
  };

  // 1) Nicht angemeldet → Anmeldung
  let p = await newPage();
  await p.goto(BASE + '/benutzer');
  check('Ohne Login Umleitung zur Anmeldung', p.url().endsWith('/anmelden'));
  await p.getByLabel('E-Mail-Adresse').fill('e2e-mitglied@test.invalid');
  await p.getByLabel('Passwort').fill('falsch-falsch');
  await p.getByRole('button', { name: 'Anmelden' }).click();
  await p.getByText('E-Mail oder Passwort ist falsch.').waitFor({ timeout: 10000 });
  check('Falsches Passwort zeigt Fehlermeldung', true);
  await p.goto(BASE + '/einrichtung');
  check('Einrichtung gesperrt, wenn Owner existiert', await visible(p.getByRole('heading', { name: 'Bereits eingerichtet' })));
  await p.goto(BASE + '/einladung/' + 'ab'.repeat(24));
  check('Ungültige Einladung erkannt', await visible(p.getByRole('heading', { name: 'Einladung ungültig' })));
  await p.context().close();

  // 2) Mitglied
  p = await newPage();
  await login(p, 'e2e-mitglied@test.invalid');
  check('Mitglied: Begrüßung mit Vorname', await visible(p.getByRole('heading', { name: /Mia/ })));
  { const n = await navLinks(p); check('Mitglied: Navigation ohne Benutzer/System, mit Dashboard + Profil', n.includes('Dashboard') && n.includes('Profil') && !n.includes('Benutzer') && !n.includes('System')); }
  await p.goto(BASE + '/benutzer');
  check('Mitglied: Benutzerverwaltung gesperrt', await visible(p.getByRole('heading', { name: 'Kein Zugriff' })));
  await p.goto(BASE + '/profil');
  await p.getByLabel('Telefonnummer', { exact: true }).fill('+49 171 000000');
  await p.getByRole('button', { name: 'Speichern', exact: true }).click();
  await p.getByText('Gespeichert.').waitFor({ timeout: 10000 });
  check('Mitglied: eigene Telefonnummer speichern', true);
  await p.screenshot({ path: OUT + '/e2e-profil.png', fullPage: true });
  await p.getByRole('button', { name: 'Abmelden' }).click();
  await p.waitForURL(BASE + '/anmelden');
  check('Abmelden funktioniert', true);
  await p.context().close();

  // 3) Admin
  p = await newPage();
  await login(p, 'e2e-admin@test.invalid');
  { const n = await navLinks(p); check('Admin: Navigation mit Benutzer und System', ['Dashboard', 'Benutzer', 'System', 'Profil'].every((x) => n.includes(x))); }
  await p.goto(BASE + '/benutzer');
  check('Admin: Benutzerliste zeigt 3 Konten', (await p.locator('tbody tr').count()) === 3);
  check('Admin: kein Tab Rollen & Rechte', (await p.getByRole('link', { name: 'Rollen & Rechte' }).count()) === 0);
  await p.screenshot({ path: OUT + '/e2e-benutzer.png', fullPage: true });
  await p.getByLabel('Suche').fill('Mia');
  await p.getByRole('button', { name: 'Filtern' }).click();
  await p.waitForURL(/q=Mia/);
  check('Admin: Suche filtert', (await p.locator('tbody tr').count()) === 1);
  await p.getByRole('link', { name: 'Mia Mitglied' }).click();
  await p.waitForURL(/\/benutzer\/3333/);
  check('Admin: Rolle Administrator nicht wählbar', (await p.locator('select[name="role_id"] option', { hasText: 'Administrator' }).count()) === 0);
  await p.locator('select[name="role_id"]').selectOption({ label: 'Mitarbeiter' });
  await p.getByRole('button', { name: 'Rolle ändern' }).click();
  await p.getByText('Rolle geändert.').waitFor({ timeout: 10000 });
  check('Admin: Rolle auf Mitarbeiter geändert', true);
  await p.screenshot({ path: OUT + '/e2e-detail.png', fullPage: true });
  await p.goto(BASE + '/benutzer/11111111-1111-4111-8111-111111111111');
  check('Admin: Owner geschützt', await visible(p.getByText('Der Owner kann nur von sich selbst geändert werden.')));
  check('Admin: keine Sperren-Schaltfläche beim Owner', (await p.getByRole('button', { name: 'Sperren' }).count()) === 0);
  await p.goto(BASE + '/benutzer/einladungen');
  await p.getByLabel('Notiz (optional)').fill('E2E-Test');
  await p.getByRole('button', { name: 'Einladung erstellen' }).click();
  const linkInput = p.getByLabel('Einladungslink');
  await linkInput.waitFor({ timeout: 10000 });
  const link = await linkInput.inputValue();
  check('Admin: Einladungslink erstellt', /\/einladung\/[0-9a-f]{48}$/.test(link));
  await p.getByAltText('QR-Code mit dem Einladungslink').waitFor({ timeout: 10000 });
  check('Admin: QR-Code angezeigt', true);
  await p.screenshot({ path: OUT + '/e2e-einladung.png', fullPage: true });
  await p.context().close();

  // 4) Einladungslink öffnen (abgemeldet)
  p = await newPage();
  await p.goto(link);
  check('Einladung: Registrierungsformular mit Rolle', await visible(p.getByText(/Du wurdest als\s*Mitglied\s*eingeladen/)));
  await p.screenshot({ path: OUT + '/e2e-registrierung.png', fullPage: true });
  await p.context().close();

  // 5) Owner
  p = await newPage();
  await login(p, 'e2e-owner@test.invalid');
  await p.goto(BASE + '/benutzer/rollen');
  check('Owner: Rollen & Rechte sichtbar', await visible(p.getByRole('heading', { name: 'Rollen & Rechte' })));
  const memberCard = p.locator('section', { has: p.getByRole('heading', { name: 'Mitglied', exact: true }) });
  await memberCard.getByLabel(/Benutzer ansehen/).check();
  await memberCard.getByRole('button', { name: 'Rechte speichern' }).click();
  await memberCard.getByText('Rechte der Rolle gespeichert.').waitFor({ timeout: 10000 });
  check('Owner: Rollenrecht vergeben', true);
  await memberCard.getByLabel(/Benutzer ansehen/).uncheck();
  await memberCard.getByRole('button', { name: 'Rechte speichern' }).click();
  await p.waitForTimeout(1500);
  await p.screenshot({ path: OUT + '/e2e-rollen.png', fullPage: false });
  await p.goto(BASE + '/system');
  await p.getByRole('heading', { name: 'Änderungsprotokoll' }).waitFor({ timeout: 10000 });
  const rows = await p.locator('section:has(h2:text("Änderungsprotokoll")) tbody tr').allTextContents();
  check('Owner: Protokoll enthält Rollenänderung', rows.some(r => r.includes('Rolle geändert')));
  check('Owner: Protokoll enthält Einladung', rows.some(r => r.includes('Einladung erstellt')));
  check('Owner: Protokoll enthält Rollenrecht', rows.some(r => r.includes('Rollenrecht geändert')));
  await p.screenshot({ path: OUT + '/e2e-system.png', fullPage: true });
  await p.goto(BASE + '/');
  await p.screenshot({ path: OUT + '/e2e-dashboard.png', fullPage: false });
  await p.context().close();

  // 6) Handy-Ansicht
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  p = await ctx.newPage();
  await login(p, 'e2e-admin@test.invalid');
  await p.screenshot({ path: OUT + '/e2e-handy.png' });
  await ctx.close();

  console.log(results.join('\n'));
  console.log('Konsolenfehler:', JSON.stringify(errors));
  await b.close();
})().catch(e => { console.log(results.join('\n')); console.error('ABBRUCH:', e.message); process.exit(1); });
