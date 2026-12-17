/* eslint-disable @typescript-eslint/no-require-imports */
// Browsertest: Ohne Klasse muss man sie zuerst eintragen. Braucht das Testkonto e2e-klasse@test.invalid (aktiv, ohne Klasse).
const { chromium } = require("playwright");
const BASE = process.env.BASE ?? "http://localhost:3123";
(async () => {
  const results = [];
  const check = (name, ok) => { results.push(`${ok ? "OK " : "FEHLER"} ${name}`); if (!ok) throw new Error(name); };
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(`${BASE}/anmelden`);
  await page.getByLabel("E-Mail-Adresse").fill("e2e-klasse@test.invalid");
  await page.getByLabel("Passwort").fill("Klassentest-2026!");
  await page.getByRole("button", { name: "Anmelden", exact: true }).click();
  await page.waitForURL(/\/profil\/klasse/, { timeout: 20000 });
  check("Nach der Anmeldung kommt die Klassen-Abfrage", true);
  await page.goto(`${BASE}/inventar`);
  await page.waitForURL(/\/profil\/klasse/, { timeout: 20000 });
  check("Andere Seiten sind gesperrt, bis die Klasse eingetragen ist", true);
  await page.getByRole("button", { name: "Speichern und weiter" }).click();
  check("Ohne Klassenstufe kein Absenden", page.url().includes("/profil/klasse"));
  await page.getByLabel("Klassenstufe").fill("7");
  await page.getByLabel("Klasse", { exact: true }).fill("7b");
  await page.getByRole("button", { name: "Speichern und weiter" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/profil/klasse"), { timeout: 20000 });
  check("Nach dem Speichern geht es zur Startseite", true);
  await page.goto(`${BASE}/inventar`);
  await page.waitForLoadState("networkidle");
  check("Danach sind die Seiten wieder erreichbar", page.url().includes("/inventar"));
  await page.goto(`${BASE}/profil/klasse`);
  await page.waitForLoadState("networkidle");
  check("Die Abfrage kommt nicht noch einmal", !page.url().includes("/profil/klasse"));
  await browser.close();
  console.log(results.join("\n"));
})().catch((e) => { console.error("ABBRUCH:", e.message); process.exit(1); });
