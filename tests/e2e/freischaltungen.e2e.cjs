/* eslint-disable @typescript-eslint/no-require-imports */
// Browsertest: Menüpunkt „Freischaltungen“. Braucht das Testkonto e2e-admin@test.invalid (aktiv, Administrator).
const { chromium } = require("playwright");
const BASE = process.env.BASE ?? "http://localhost:3123";
(async () => {
  const results = [];
  const check = (name, ok) => { results.push(`${ok ? "OK " : "FEHLER"} ${name}`); if (!ok) throw new Error(name); };
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 420, height: 900 } });
  await page.goto(`${BASE}/anmelden`);
  await page.getByLabel("E-Mail-Adresse").fill("e2e-admin@test.invalid");
  await page.getByLabel("Passwort").fill("Admintest-2026!");
  await page.getByRole("button", { name: "Anmelden", exact: true }).click();
  await page.waitForURL((u) => u.pathname === "/", { timeout: 20000 });
  await page.getByRole("button", { name: "Mehr" }).click();
  const link = page.getByRole("dialog", { name: "Alle Bereiche" }).getByRole("link", { name: "Freischaltungen" });
  check("Menüpunkt „Freischaltungen“ unter Mehr", await link.isVisible());
  await link.click();
  await page.waitForURL(/\/freischaltungen/, { timeout: 20000 });
  await page.getByRole("heading", { name: "Freischaltungen", level: 1 }).waitFor();
  check("Seite öffnet sich", true);
  await page.getByRole("textbox", { name: "E-Mail-Adresse" }).fill("menue-test@test.invalid");
  await page.getByLabel("Vorname").fill("Mena");
  await page.getByLabel("Nachname").fill("Test");
  await page.getByLabel("Klassenstufe (optional)").fill("6");
  await page.getByRole("button", { name: "E-Mail freischalten" }).click();
  await page.getByText("menue-test@test.invalid ist freigeschaltet").waitFor({ timeout: 15000 });
  check("E-Mail freischalten funktioniert", true);
  await page.reload();
  const row = page.getByRole("listitem", { name: "Mena Test" });
  check("Eintrag steht in der Liste (wartet auf Aktivierung)", (await row.innerText()).includes("Wartet auf Aktivierung"));
  await page.screenshot({ path: process.env.SHOT ?? "freischaltungen.png", fullPage: true });
  await row.getByRole("button", { name: "Widerrufen" }).click();
  await row.getByRole("button", { name: "Widerrufen" }).waitFor({ state: "detached", timeout: 15000 });
  await page.waitForTimeout(1500);
  check("Widerrufen funktioniert", (await page.getByRole("listitem", { name: "Mena Test" }).innerText()).includes("Widerrufen"));
  await browser.close();
  console.log(results.join("\n"));
})().catch((e) => { console.error("ABBRUCH:", e.message); process.exit(1); });
