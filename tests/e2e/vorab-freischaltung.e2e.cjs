/* eslint-disable @typescript-eslint/no-require-imports */
// Browsertest: Konto aktivieren (Schritt 1 E-Mail, Schritt 2 Passwort). Legt kein Konto an.
const { chromium } = require("playwright");
const BASE = process.env.BASE ?? "http://localhost:3123";
const EMAIL = process.env.VORAB_EMAIL ?? "e2e-vorab@test.invalid";
(async () => {
  const results = [];
  const check = (name, ok) => { results.push(`${ok ? "OK " : "FEHLER"} ${name}`); if (!ok) throw new Error(name); };
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(`${BASE}/anmelden`);
  check("Link „Konto aktivieren“ auf der Anmeldeseite", await page.getByRole("link", { name: "Konto aktivieren" }).isVisible());
  await page.getByLabel("E-Mail-Adresse").fill(EMAIL);
  await page.getByLabel("Passwort").fill("irgendwas12345");
  await page.getByRole("button", { name: "Anmelden" }).click();
  await page.getByText("noch kein Passwort festgelegt").waitFor({ timeout: 15000 });
  check("Anmeldeversuch ohne Passwort zeigt Hinweis", true);
  await page.goto(`${BASE}/aktivieren`);
  await page.getByLabel("E-Mail-Adresse").fill("fremd@test.invalid");
  await page.getByRole("button", { name: "Weiter" }).click();
  await page.getByText("keine Freischaltung").waitFor({ timeout: 15000 });
  check("Fremde E-Mail wird abgelehnt", true);
  await page.getByLabel("E-Mail-Adresse").fill(EMAIL);
  await page.getByRole("button", { name: "Weiter" }).click();
  await page.getByText("Bitte such dir jetzt noch ein Passwort aus").waitFor({ timeout: 15000 });
  check("Freigeschaltete E-Mail führt zur Passwort-Auswahl", await page.getByLabel("Neues Passwort").isVisible());
  await page.getByLabel("Neues Passwort").fill("kurz");
  await page.getByLabel("Passwort wiederholen").fill("kurz");
  await page.getByLabel("Neues Passwort").evaluate((el) => el.removeAttribute("minlength"));
  await page.getByLabel("Passwort wiederholen").evaluate((el) => el.removeAttribute("minlength"));
  await page.getByRole("button", { name: "Konto aktivieren" }).click();
  await page.getByText("mindestens 10 Zeichen").waitFor({ timeout: 15000 });
  check("Zu kurzes Passwort wird abgelehnt", true);
  await page.screenshot({ path: process.env.SHOT ?? "aktivieren.png" });
  await browser.close();
  console.log(results.join("\n"));
})().catch((e) => { console.error("ABBRUCH:", e.message); process.exit(1); });
