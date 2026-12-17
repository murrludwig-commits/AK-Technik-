/* eslint-disable @typescript-eslint/no-require-imports */
// Browsertest Anwesenheit & Stunden (Rangliste, Einzelnachweis, Rechte).
// Braucht: e2e-std-a@ (Admin Anton, 4 h bestätigt) und e2e-std-m@ (Mitglied Mara, 5 h automatisch), Passwort StdTest-2026!.
const { chromium } = require("playwright");
const BASE = process.env.BASE ?? "http://localhost:3123";
const results = [];
(async () => {
  const check = (name, ok, extra = "") => { results.push(`${ok ? "OK " : "FEHLER"} ${name}${ok ? "" : ` → ${String(extra).slice(0, 400)}`}`); if (!ok) throw new Error(name); };
  const browser = await chromium.launch();
  async function login(email) {
    const ctx = await browser.newContext({ viewport: { width: 400, height: 900 } });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/anmelden`);
    await page.getByLabel("E-Mail-Adresse").fill(email);
    await page.getByLabel("Passwort").fill("StdTest-2026!");
    await page.getByRole("button", { name: "Anmelden", exact: true }).click();
    await page.waitForURL((u) => u.pathname === "/", { timeout: 20000 });
    return page;
  }
  const rank = (page) => page.locator(".hours-rank").innerText();

  const m = await login("e2e-std-m@test.invalid");
  await m.goto(`${BASE}/stunden`);
  await m.locator(".hours-rank").waitFor();
  let t = await rank(m);
  const iMara = t.indexOf("Mara Std"), iAnton = t.indexOf("Anton Std");
  check("Rangliste: Mara (5 h) vor Anton (4 h)", iMara >= 0 && iAnton > iMara && t.includes("5 h") && t.includes("4 h"), t);
  check("Eigene Zeile markiert", (await m.locator(".hours-rank__row.is-me").innerText()).includes("Mara Std (du)"));
  check("Eigene Kachel zeigt Gesamtstunden", (await m.locator(".hours-me").innerText()).includes("5 h"));
  const nachweis = await m.locator("section", { has: m.locator("#h-nachweis") }).innerText();
  check("Einzelnachweis: STD-Konzert, Ton, automatisch", nachweis.includes("STD-Konzert") && nachweis.includes("Ton") && nachweis.includes("automatisch"), nachweis);
  check("Mitglied kann fremde Nachweise nicht öffnen (kein Link)", (await m.locator(".hours-rank__row", { hasText: "Anton Std" }).locator("a").count()) === 0);
  await m.goto(`${BASE}/stunden?zeitraum=vorjahr`);
  await m.getByText("noch keine Stunden erfasst").waitFor({ timeout: 15000 });
  check("Letztes Schuljahr: leer", true);
  await m.goto(`${BASE}/stunden?zeitraum=monat`);
  await m.locator(".hours-rank").waitFor();
  check("Dieser Monat enthält den Auftrag", (await rank(m)).includes("Mara Std"));

  const a = await login("e2e-std-a@test.invalid");
  await a.goto(`${BASE}/stunden`);
  await a.locator(".hours-rank").waitFor();
  await a.locator(".hours-rank__row", { hasText: "Mara Std" }).getByRole("link").click();
  await a.waitForURL(/person=/, { timeout: 15000, waitUntil: "commit" });
  await a.getByRole("heading", { name: "Aufträge von Mara Std" }).waitFor({ timeout: 15000 });
  const n2 = await a.locator("section", { has: a.locator("#h-nachweis") }).innerText();
  check("Admin öffnet Nachweis von Mara", n2.includes("STD-Konzert") && n2.includes("5 h"), n2);
  const antonOwn = await a.locator(".hours-rank__row.is-me").innerText();
  check("Admin: eigene 4 h (bestätigt)", antonOwn.includes("4 h"), antonOwn);

  // Mitglied versucht fremden Nachweis per Adresse
  const antonRow = await a.locator(".hours-rank__row.is-me a").getAttribute("href");
  await m.goto(`${BASE}${antonRow}`);
  await m.getByText("sehen nur Admins").waitFor({ timeout: 15000 });
  check("Mitglied: fremder Nachweis per Adresse gesperrt", true);
  await m.goto(`${BASE}/stunden`);
  await m.locator(".hours-rank").waitFor();
  await m.screenshot({ path: process.env.SHOT ?? "stunden.png" });
  await browser.close();
  console.log(results.join("\n"));
})().catch((e) => { console.log(results.join("\n")); console.error("ABBRUCH:", e.message); process.exit(1); });
