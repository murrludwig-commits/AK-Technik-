/* eslint-disable @typescript-eslint/no-require-imports */
// Browsertest: Anzahl der Symbole in der unteren Leiste (automatisch nach Gerät und selbst gewählt).
// Braucht das Testkonto e2e-gt-admin@test.invalid (Passwort Gesamttest-2026!).
const { chromium } = require("playwright");
const BASE = process.env.BASE ?? "http://localhost:3123";
const DIR = process.env.SHOTDIR ?? ".";
(async () => {
  const results = [];
  const check = (name, ok) => { results.push(`${ok ? "OK " : "FEHLER"} ${name}`); if (!ok) throw new Error(name); };
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 375, height: 800 } });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/anmelden`);
  await page.getByLabel("E-Mail-Adresse").fill("e2e-gt-admin@test.invalid");
  await page.getByLabel("Passwort").fill("Gesamttest-2026!");
  await page.getByRole("button", { name: "Anmelden", exact: true }).click();
  await page.waitForURL((u) => u.pathname === "/", { timeout: 20000 });
  const count = () => page.getByRole("navigation", { name: "Hauptnavigation" }).locator("a").count();
  check("Kleines Handy (375 px): 4 Symbole", (await count()) === 4);
  await page.setViewportSize({ width: 430, height: 900 });
  await page.waitForTimeout(300);
  check("Großes Handy (430 px): 5 Symbole", (await count()) === 5);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(300);
  check("PC (1280 px): 8 Symbole", (await count()) === 8);
  await page.screenshot({ path: `${DIR}/leiste-pc.png` });
  await page.setViewportSize({ width: 375, height: 800 });
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: "Mehr" }).click();
  await page.getByRole("button", { name: "Leiste anpassen" }).click();
  await page.getByLabel("Symbole in der Leiste").selectOption("6");
  await page.screenshot({ path: `${DIR}/leiste-anpassen.png` });
  await page.getByRole("button", { name: "Speichern" }).click();
  await page.waitForTimeout(300);
  check("Selbst gewählt: 6 Symbole auf dem Handy", (await count()) === 6);
  await page.reload();
  await page.waitForLoadState("networkidle");
  check("Wahl bleibt nach Neuladen erhalten", (await count()) === 6);
  await page.screenshot({ path: `${DIR}/leiste-6.png` });
  await page.getByRole("button", { name: "Mehr" }).click();
  await page.getByRole("button", { name: "Leiste anpassen" }).click();
  await page.getByRole("button", { name: "Standard" }).click();
  await page.waitForTimeout(300);
  check("„Standard“ stellt wieder auf automatisch (4)", (await count()) === 4);
  await browser.close();
  console.log(results.join("\n"));
})().catch((e) => { console.error("ABBRUCH:", e.message); process.exit(1); });
