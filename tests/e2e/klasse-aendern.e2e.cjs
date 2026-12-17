/* eslint-disable @typescript-eslint/no-require-imports */
// Browsertest Klasse ändern im Profil. Braucht: e2e-kl@test.invalid (Schülerin Kim, 7b), Passwort KlTest-2026!.
const { chromium } = require("playwright");
const BASE = process.env.BASE ?? "http://localhost:3123";
const results = [];
(async () => {
  const check = (name, ok, extra = "") => { results.push(`${ok ? "OK " : "FEHLER"} ${name}${ok ? "" : ` → ${String(extra).slice(0, 300)}`}`); if (!ok) throw new Error(name); };
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 420, height: 900 } });
  await page.goto(`${BASE}/anmelden`);
  await page.getByLabel("E-Mail-Adresse").fill("e2e-kl@test.invalid");
  await page.getByLabel("Passwort").fill("KlTest-2026!");
  await page.getByRole("button", { name: "Anmelden", exact: true }).click();
  await page.waitForURL((u) => u.pathname === "/", { timeout: 20000 });
  await page.goto(`${BASE}/profil`);
  await page.getByRole("link", { name: "Klasse ändern" }).click();
  await page.waitForURL(/\/profil\/klasse\/aendern/, { timeout: 15000, waitUntil: "commit" });
  const level = page.getByLabel("Klassenstufe");
  await level.waitFor();
  check("Formular mit bisheriger Klasse vorausgefüllt", (await level.inputValue()) === "7" && (await page.getByLabel("Klasse", { exact: true }).inputValue()) === "7b");
  check("Schülerin kann nicht zu Lehrer/in wechseln", (await page.locator('select[name="person_type"] option[value="lehrer"]').count()) === 0);
  check("Niedrigere Stufe im Formular gesperrt (min = 7)", (await level.getAttribute("min")) === "7");
  await level.fill("8");
  await page.getByLabel("Klasse", { exact: true }).fill("8a");
  await page.getByRole("button", { name: "Klasse speichern" }).click();
  await page.getByText("Deine Klasse ist geändert").waitFor({ timeout: 15000 });
  await page.goto(`${BASE}/profil`);
  const daten = await page.locator("section", { has: page.locator("#h-meine-daten") }).innerText();
  check("Profil zeigt neue Klasse 8a und neues Austrittsjahr", daten.includes("8a") && /31\. Juli \d{4}/.test(daten), daten);
  await browser.close();
  console.log(results.join("\n"));
})().catch((e) => { console.log(results.join("\n")); console.error("ABBRUCH:", e.message); process.exit(1); });
