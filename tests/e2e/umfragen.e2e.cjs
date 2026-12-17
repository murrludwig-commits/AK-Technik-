/* eslint-disable @typescript-eslint/no-require-imports */
// Browsertest Umfragen: Abstimmung mit Namen, anonyme Umfrage, Terminfindung, Beenden.
// Braucht: e2e-uf-a@ (Admin Anna), e2e-uf-m@ (Max), e2e-uf-n@ (Nora), Passwort UfTest-2026!.
const { chromium } = require("playwright");
const BASE = process.env.BASE ?? "http://localhost:3123";
const results = [];
(async () => {
  const check = (name, ok, extra = "") => { results.push(`${ok ? "OK " : "FEHLER"} ${name}${ok ? "" : ` → ${String(extra).slice(0, 300)}`}`); if (!ok) throw new Error(name); };
  const browser = await chromium.launch();
  async function login(email) {
    const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/anmelden`);
    await page.getByLabel("E-Mail-Adresse").fill(email);
    await page.getByLabel("Passwort").fill("UfTest-2026!");
    await page.getByRole("button", { name: "Anmelden", exact: true }).click();
    await page.waitForURL((u) => u.pathname === "/", { timeout: 20000 });
    return page;
  }
  const local = (days, h) => { const d = new Date(Date.now() + days * 86400000); d.setHours(h, 0, 0, 0); const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(h)}:00`; };

  const max = await login("e2e-uf-m@test.invalid");
  // 1) Abstimmung mit Frist
  await max.goto(`${BASE}/umfragen/neu`);
  await max.getByLabel("Frage / Titel").fill("UF-T-Shirt-Farbe");
  await max.getByLabel("Antwort 1", { exact: true }).fill("Schwarz");
  await max.getByLabel("Antwort 2", { exact: true }).fill("Blau");
  await max.getByLabel("Abstimmen bis (optional)").fill(local(3, 18));
  await max.getByRole("button", { name: "Umfrage starten" }).click();
  await max.waitForURL(/\/umfragen\/[0-9a-f-]{36}$/, { timeout: 15000, waitUntil: "commit" });
  const pollUrl = max.url();
  await max.getByRole("heading", { name: "UF-T-Shirt-Farbe" }).waitFor();
  check("Abstimmung angelegt, Frist angezeigt", (await max.locator("body").innerText()).includes("läuft bis"));

  const nora = await login("e2e-uf-n@test.invalid");
  await nora.goto(`${BASE}/umfragen`);
  const row = nora.locator(".list__row", { hasText: "UF-T-Shirt-Farbe" });
  await row.waitFor();
  check("Liste zeigt Umfrage als offen", (await row.innerText()).includes("offen"));
  await row.getByRole("link").click();
  await nora.getByRole("heading", { name: "Abstimmen" }).waitFor({ timeout: 15000 });
  await nora.getByLabel("Blau").check();
  await nora.getByRole("button", { name: "Abstimmen", exact: true }).click();
  await nora.getByText("deine Stimme ist gespeichert").waitFor({ timeout: 15000 });
  await nora.reload();
  const res = await nora.locator("section", { has: nora.locator("#h-ergebnis") }).innerText();
  check("Ergebnis mit Namen (nicht anonym)", res.includes("Nora Uf") && res.includes("Blau ✓"), res);

  // 2) Anonyme Umfrage
  await max.goto(`${BASE}/umfragen/neu`);
  await max.getByLabel("Frage / Titel").fill("UF-Zufriedenheit");
  await max.getByLabel("Antwort 1", { exact: true }).fill("Gut");
  await max.getByLabel("Antwort 2", { exact: true }).fill("Geht so");
  await max.getByLabel("Anonym").check();
  await max.getByRole("button", { name: "Umfrage starten" }).click();
  await max.waitForURL(/\/umfragen\/[0-9a-f-]{36}$/, { timeout: 15000, waitUntil: "commit" });
  const anonUrl = max.url();
  await nora.goto(anonUrl);
  await nora.getByLabel("Gut").check();
  await nora.getByRole("button", { name: "Abstimmen", exact: true }).click();
  await nora.getByText("Du hast anonym abgestimmt").waitFor({ timeout: 15000 });
  await nora.reload();
  await nora.locator("#h-ergebnis").waitFor();
  check("Anonym: nach Abstimmung kein Formular mehr", (await nora.locator("#h-abstimmen").count()) === 0);
  const anna = await login("e2e-uf-a@test.invalid");
  await anna.goto(anonUrl);
  const ar = await anna.locator("section", { has: anna.locator("#h-ergebnis") }).innerText();
  check("Anonym: auch Admin sieht keine Namen", ar.includes("Gut") && !ar.includes("Nora"), ar);

  // 3) Terminfindung
  await max.goto(`${BASE}/umfragen/neu`);
  await max.locator("label.segmented__opt", { hasText: "Terminfindung" }).click();
  await max.getByLabel("Frage / Titel").fill("UF-Probe finden");
  await max.getByLabel("Vorschlag 1: Datum und Uhrzeit").fill(local(5, 15));
  await max.getByLabel("Vorschlag 2: Datum und Uhrzeit").fill(local(6, 16));
  await max.getByRole("button", { name: "Umfrage starten" }).click();
  await max.waitForURL(/\/umfragen\/[0-9a-f-]{36}$/, { timeout: 15000, waitUntil: "commit" });
  const termUrl = max.url();
  await max.locator("#h-abstimmen").waitFor();
  const boxes = max.locator('.poll-choice input[type="checkbox"]');
  check("Terminfindung: Mehrfachauswahl mit Datum", (await boxes.count()) === 2 && /15:00 Uhr/.test(await max.locator(".poll-choices").innerText()));
  await boxes.nth(0).check(); await boxes.nth(1).check();
  await max.getByRole("button", { name: "Abstimmen", exact: true }).click();
  await max.getByText("deine Stimme ist gespeichert").waitFor({ timeout: 15000 });
  await anna.goto(termUrl);
  await anna.locator("#h-ergebnis").waitFor();
  check("Admin kann besten Termin eintragen", (await anna.getByRole("link", { name: "Besten Termin in den Kalender eintragen" }).count()) === 1);

  // 4) Beenden
  await max.goto(pollUrl);
  await max.getByRole("button", { name: "Umfrage beenden" }).click();
  await max.getByText(/haben abgestimmt · beendet/).waitFor({ timeout: 15000 });
  await nora.goto(pollUrl);
  await nora.locator("#h-ergebnis").waitFor();
  check("Beendet: kein Abstimmen mehr", (await nora.locator("#h-abstimmen").count()) === 0 && (await nora.locator("body").innerText()).includes("beendet"));
  check("Nora sieht keinen Verwalten-Bereich", (await nora.locator("#h-verwalten").count()) === 0);
  await nora.goto(`${BASE}/umfragen`);
  await nora.screenshot({ path: process.env.SHOT ?? "umfragen.png" });
  await browser.close();
  console.log(results.join("\n"));
})().catch((e) => { console.log(results.join("\n")); console.error("ABBRUCH:", e.message); process.exit(1); });
