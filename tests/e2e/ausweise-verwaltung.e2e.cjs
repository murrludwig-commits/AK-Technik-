/* eslint-disable @typescript-eslint/no-require-imports -- eigenständiges Node-Skript */
// Browsertest Phase 7: Karten, Design, Druck/Bild, Sperren, Verlust, Neu ausstellen,
// manuelle Prüfung, Besucherausweis (Link ohne Anmeldung + Kamera-Scan), Scanprotokoll.
const { chromium } = require('playwright');
const fs = require('fs');
const { execSync } = require('child_process');
const BASE = process.env.E2E_BASE || 'http://localhost:3000';
const OUT = process.env.E2E_OUT || '.';
const results = [];
const check = (n, c) => results.push((c ? 'OK   ' : 'FAIL ') + n);
const visible = (loc, t = 12000) => loc.first().waitFor({ timeout: t }).then(() => true).catch(() => false);
// 1×1-PNG (Cyan) als Test-Logo
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

async function login(p, email) {
  await p.goto(BASE + '/anmelden');
  await p.getByLabel('E-Mail-Adresse').fill(email);
  await p.getByLabel('Passwort').fill('Testpasswort123');
  await p.getByRole('button', { name: 'Anmelden' }).click();
  await p.waitForURL(BASE + '/');
  await p.waitForLoadState('networkidle');
}
const heading = (p, name) => p.locator('#inhalt h1:visible', { hasText: name });
const memberRow = (p) => p.locator('tr', { hasText: 'Mia Mitglied' });

(async () => {
  const errors = [];
  const watch = (p) => { p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); p.on('pageerror', (e) => errors.push(e.message)); };
  let b = await chromium.launch();
  const opts = { viewport: { width: 1280, height: 950 }, locale: 'de-DE', timezoneId: 'Europe/Berlin', acceptDownloads: true };

  // --- Mitglied: Karte mit Nummer, Live-Siegel; Verwaltung gesperrt
  const mctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin' });
  const m = await mctx.newPage(); watch(m);
  await login(m, 'e2e-mitglied@test.invalid');
  await m.goto(BASE + '/ausweis');
  await heading(m, 'Mein Ausweis').waitFor();
  const cardText = (await m.locator('.badge-card__num', { hasText: 'Karte' }).first().textContent()) || '';
  const cardNo = (cardText.match(/K-\d{5}/) || [''])[0];
  check('Mitglied hat Kartennummer', /^K-\d{5}$/.test(cardNo));
  await m.waitForFunction(() => /LIVE \d\d:\d\d:\d\d/.test(document.querySelector('.live-seal')?.textContent || ''), null, { timeout: 10000 }).catch(() => {});
  const t1 = await m.locator('.live-seal').textContent();
  await m.waitForTimeout(1300);
  check('Live-Siegel läuft (Uhr ändert sich)', /LIVE \d\d:\d\d:\d\d/.test(t1 || '') && t1 !== await m.locator('.live-seal').textContent());
  for (const path of ['/ausweis/verwaltung', '/ausweis/druck?k=00000000-0000-4000-8000-000000000000', '/ausweis/protokoll']) {
    await m.goto(BASE + path);
    check(`Mitglied: ${path.split('?')[0]} gesperrt`, await visible(m.getByRole('heading', { name: 'Kein Zugriff' })));
  }

  // --- Admin: Verwaltung, Design mit Logo
  const actx = await b.newContext(opts);
  const a = await actx.newPage(); watch(a);
  await login(a, 'e2e-admin@test.invalid');
  await a.goto(BASE + '/ausweis/verwaltung');
  await heading(a, 'Ausweise verwalten').waitFor();
  check('Verwaltung listet Mia mit Karte', await visible(memberRow(a).getByText(cardNo)));
  await a.getByLabel('Titel', { exact: true }).fill('AK Technik Test');
  await a.getByLabel('Untertitel (z. B. Schulname)').fill('Gesamtschule Nord');
  await a.locator('#logo').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: PNG });
  await a.getByRole('button', { name: 'Design speichern' }).click();
  check('Design gespeichert', await visible(a.getByText('Ausweis-Design gespeichert.')));
  await a.goto(BASE + '/ausweis');
  check('Eigener Titel und Untertitel auf dem Ausweis', await visible(a.locator('.badge-card__title', { hasText: 'AK Technik Test' })) && await visible(a.getByText('Gesamtschule Nord')));
  check('Logo auf dem Ausweis', (await a.locator('.badge-card__logo').count()) === 1);

  // --- Drucken (ausgewählt) + Bild
  await a.goto(BASE + '/ausweis/verwaltung');
  await memberRow(a).getByRole('checkbox').check();
  await a.getByRole('button', { name: 'Ausgewählte drucken' }).click();
  await heading(a, 'Ausweise drucken (1)').waitFor();
  check('Druckansicht mit Karte und QR', await visible(a.locator('.badge-card--print', { hasText: cardNo })) && (await a.locator('.badge-card__qrsvg svg').count()) === 1);
  const dl = a.waitForEvent('download');
  await a.getByRole('button', { name: 'Als Bild speichern' }).click();
  const png = await dl;
  const pngPath = await png.path();
  check('Karte als Bild (PNG)', png.suggestedFilename() === `Ausweis-${cardNo}.png` && fs.readFileSync(pngPath).subarray(1, 4).toString() === 'PNG');
  await a.goto(BASE + '/ausweis/verwaltung');
  check('Druck vermerkt', !(await memberRow(a).locator('td').nth(4).textContent()).includes('–'));

  // --- Manuelle Prüfung
  await a.goto(BASE + '/ausweis/pruefen');
  await a.getByLabel('Karten- oder Mitgliedsnummer').fill(cardNo.replace('K-', 'k').replace(/^k0+/, 'k'));
  await a.getByRole('button', { name: 'Prüfen' }).click();
  check('Manuell: gültig', await visible(a.getByText('Ausweis gültig')));
  check('Manuell: Hinweis Foto vergleichen', await visible(a.getByText(/Manuelle Eingabe: Die Nummer allein beweist nicht/)));
  check('Manuell: Berechtigungen aufklappbar', await visible(a.getByText(/Berechtigungen \(\d+\)/)));

  // --- Sperren → ungültig, Mitglied sieht Sperre, Warnung an Verwalter; freigeben
  await a.goto(BASE + '/ausweis/verwaltung');
  await memberRow(a).getByText('Aktionen').click();
  await memberRow(a).getByLabel('Grund').fill('Ausweis verliehen');
  await memberRow(a).getByRole('button', { name: 'Sperren' }).click();
  check('Gesperrt', await visible(a.getByText('Karte gesperrt. Die Person wurde benachrichtigt.')));
  await a.goto(BASE + `/ausweis/pruefen/nr/${cardNo}`);
  check('Gesperrte Karte ungültig', await visible(a.getByText(/Ausweis gesperrt: Ausweis verliehen/)));
  // Warnung geht an die ANDEREN Verwalter (wer prüft, sieht das Ergebnis selbst) – hier der Owner
  const octx = await b.newContext(opts);
  const o = await octx.newPage(); watch(o);
  await login(o, 'e2e-owner@test.invalid');
  await o.goto(BASE + '/benachrichtigungen');
  check('Missbrauchswarnung an andere Verwalter', await visible(o.getByText(new RegExp(`Ausweis-Warnung: ${cardNo}`))));
  await octx.close();
  await m.goto(BASE + '/ausweis');
  check('Mitglied sieht Sperre, kein QR', await visible(m.getByText(/Dein Ausweis ist gesperrt: Ausweis verliehen/)) && (await m.getByAltText('QR-Code des Ausweises zur Prüfung').count()) === 0);
  await a.goto(BASE + '/ausweis/verwaltung');
  await memberRow(a).getByText('Aktionen').click();
  await memberRow(a).getByRole('button', { name: 'Wieder freigeben' }).click();
  check('Wieder freigegeben', await visible(a.getByText('Karte wieder gültig.')));

  // --- Verlust melden → Neu ausstellen
  await m.goto(BASE + '/ausweis');
  await m.getByLabel(/Ja, mein Ausweis ist verloren/).check();
  await m.getByRole('button', { name: 'Verlust melden und sperren' }).click();
  check('Verlust gemeldet', await visible(m.getByText(/Verlust gemeldet. Dein Ausweis ist gesperrt/)));
  await a.goto(BASE + '/ausweis/verwaltung');
  check('Verwaltung warnt vor verlorenem Ausweis', await visible(a.getByText(/gesperrt oder verloren gemeldet: Mia Mitglied/)));
  await memberRow(a).getByText('Aktionen').click();
  await memberRow(a).getByLabel('Alte Karte sofort ungültig machen').check();
  await memberRow(a).getByRole('button', { name: 'Neu ausstellen' }).click();
  check('Neu ausgestellt', await visible(a.getByText(/Neue Karte ausgestellt/)));
  const newNo = ((await memberRow(a).locator('td').nth(2).textContent()) || '').trim();
  check('Neue Kartennummer', /^K-\d{5}$/.test(newNo) && newNo !== cardNo);
  await a.goto(BASE + `/ausweis/pruefen/nr/${cardNo}`);
  check('Alte Karte ungültig', await visible(a.getByText(/Alte Karte – sie wurde durch eine neue ersetzt/)));
  await m.goto(BASE + '/ausweis');
  check('Mitglied hat wieder QR-Code', await visible(m.getByAltText('QR-Code des Ausweises zur Prüfung')));

  // --- Besucherausweis
  await a.goto(BASE + '/ausweis/verwaltung#besucher');
  await a.getByLabel('Name', { exact: true }).fill('Herr Licht');
  await a.getByLabel('Firma / Schule (optional)').fill('Bühnenfirma');
  await a.getByLabel('Zweck (optional)').fill('Lichtaufbau');
  await a.getByRole('button', { name: 'Besucherausweis ausstellen' }).click();
  check('Besucherausweis ausgestellt', await visible(a.getByText(/Besucherausweis ausgestellt/)));
  const link = (await a.locator('.copy-link').first().textContent()) || '';
  check('Besucher-Link angezeigt', /\/b\/[0-9a-f]{32}$/.test(link));
  const vctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'de-DE', timezoneId: 'Europe/Berlin' });
  const v = await vctx.newPage(); watch(v);
  await v.goto(link);
  check('Besucher ohne Anmeldung: Ausweis sichtbar', await visible(v.getByText('Herr Licht')) && await visible(v.getByText('Bühnenfirma · Lichtaufbau')));
  const vqr = v.getByAltText('QR-Code des Ausweises zur Prüfung');
  check('Besucher: QR-Code', await visible(vqr));
  fs.writeFileSync(OUT + '/besucher-qr.png', Buffer.from((await vqr.getAttribute('src')).split(',')[1], 'base64'));
  check('Besucherseite ohne Navigation', (await v.locator('nav[aria-label="Hauptnavigation"]').count()) === 0);
  await v.goto(BASE + '/b/' + 'f'.repeat(32));
  check('Falscher Besucher-Link erklärt', await visible(v.getByText('Besucherausweis nicht gefunden')));
  await b.close();

  // --- Admin scannt den Besucher-Code mit (simulierter) Kamera
  execSync(`ffmpeg -loglevel error -y -loop 1 -i ${OUT}/besucher-qr.png -vf "format=rgb24,scale=360:360,pad=640:480:140:60:white,format=yuv420p" -t 6 -r 15 ${OUT}/besucher.y4m`);
  b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${OUT}/besucher.y4m`] });
  const sctx = await b.newContext({ ...opts, permissions: ['camera'] });
  const s = await sctx.newPage(); watch(s);
  await login(s, 'e2e-admin@test.invalid');
  await s.goto(BASE + '/ausweis/pruefen');
  await s.getByRole('button', { name: 'Kamera starten' }).click();
  await s.waitForURL(/\/ausweis\/pruefen\/[0-9a-f]{32}$/, { timeout: 20000 }).catch(() => {});
  check('Besucher-Scan: gültig', await visible(s.getByText('Besucherausweis gültig')));
  check('Besucher-Scan: Art „Besucher-Link“', await visible(s.getByText(/Geprüft über: Besucher-Link/)));

  // --- Scanprotokoll + CSV
  await s.goto(BASE + '/ausweis/protokoll');
  await heading(s, 'Scanprotokoll').waitFor();
  check('Protokoll zeigt manuelle Prüfung und Besucher', await visible(s.getByRole('cell', { name: 'Manuelle Eingabe' })) && await visible(s.getByRole('cell', { name: 'Besucher-Link' })));
  await s.getByLabel('Ergebnis').selectOption('ungueltig');
  await s.getByRole('button', { name: 'Filtern' }).click();
  await s.waitForURL(/nur=ungueltig/);
  const chips = await s.locator('tbody .chip').allTextContents();
  check('Filter: nur ungültige', chips.length > 0 && chips.every((c) => c === 'ungültig'));
  const csvDl = s.waitForEvent('download');
  await s.getByRole('link', { name: 'Export (CSV)' }).click();
  const csv = fs.readFileSync(await (await csvDl).path(), 'utf8');
  check('CSV-Export', csv.includes('Zeit;Ergebnis;Grund;Art;Karte;Name;Geprüft von') && csv.includes('ungültig'));

  check('Keine Konsolenfehler', errors.length === 0);
  console.log(results.join('\n'));
  if (errors.length) console.log('Fehler:', errors);
  await b.close();
})().catch((e) => { console.log(results.join('\n')); console.error('ABBRUCH:', e.message); process.exit(1); });
