/* eslint-disable @typescript-eslint/no-require-imports */
// Browsertest: neue Befehle von AK Info (Befehlsmodus) – Defekt melden, Fragen, Antwortknöpfe, lockerer Ton für Schüler.
// Braucht: Konto e2e-ki@test.invalid (Admin, Schüler), Gerät „GT2-Beamer“, Auftrag „GT2-Sommerfest“ mit Checkliste.
const { chromium } = require("playwright");
const BASE = process.env.BASE ?? "http://localhost:3123";
const results = [];
(async () => {
  const check = (name, ok, extra = "") => { results.push(`${ok ? "OK " : "FEHLER"} ${name}${ok ? "" : ` → ${extra.slice(0, 300)}`}`); if (!ok) throw new Error(name); };
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 420, height: 900 } });
  await page.goto(`${BASE}/anmelden`);
  await page.getByLabel("E-Mail-Adresse").fill("e2e-ki@test.invalid");
  await page.getByLabel("Passwort").fill("KiTest-2026!xy");
  await page.getByRole("button", { name: "Anmelden", exact: true }).click();
  await page.waitForURL((u) => u.pathname === "/", { timeout: 20000 });
  await page.getByRole("button", { name: /öffnen/ }).first().click();
  const panel = page.locator(".ak-panel");
  await panel.waitFor({ timeout: 15000 });
  const box = panel.locator("textarea, input[type=text]").first();
  const count = async () => panel.locator(".ai-msg--assistant").count();
  async function lastText() {
    let t = "";
    for (let i = 0; i < 60; i++) { t = (await panel.locator(".ai-msg--assistant").last().innerText()).trim(); if (t) break; await page.waitForTimeout(500); }
    await page.waitForTimeout(300);
    return panel.locator(".ai-msg--assistant").last().innerText();
  }
  async function say(text) {
    const before = await count();
    await box.fill(text);
    await panel.getByRole("button", { name: "Senden" }).click();
    for (let i = 0; i < 60 && (await count()) <= before; i++) await page.waitForTimeout(500);
    return lastText();
  }
  let t = await say("Was fehlt noch beim GT2-Sommerfest?");
  check("Checkliste: offene Punkte", t.includes("Kabel prüfen") && t.includes("Funkmikros laden"), t);
  t = await say("Wer ist Ansprechpartner für das GT2-Sommerfest?");
  check("Ansprechpartner", t.includes("Förderverein"), t);
  t = await say("Wer ist beim GT2-Sommerfest dabei?");
  check("Wer ist dabei (Leitung)", t.includes("Leitung: Kai KI"), t);
  t = await say("Der GT2-Beamer ist kaputt, die Lampe flackert");
  check("Defekt melden → Vorschlag, lockerer Ton mit Emoji", t.includes("👉") && (await panel.innerText()).includes("Defekt melden: GT2-Beamer"), t);
  await panel.getByRole("button", { name: "Bestätigen" }).last().click();
  await panel.getByText(/Als defekt gemeldet/).waitFor({ timeout: 20000 });
  check("Bestätigt → Gerät als defekt gemeldet", true);
  t = await say("am Freitag");
  const chips = panel.locator(".ai-choices button");
  check("Antwortknöpfe für fehlende Uhrzeit", (await chips.count()) > 0 && (await chips.first().innerText()).includes("Uhr"), t);
  const before = await count();
  await chips.nth(2).click();
  for (let i = 0; i < 60 && (await count()) <= before; i++) await page.waitForTimeout(500);
  t = await lastText();
  check("Knopf antippen sendet die Antwort (Uhrzeit gemerkt)", /Uhrzeit: 1\d:00/.test(t), t);
  await page.screenshot({ path: process.env.SHOT ?? "ki2.png" });
  await browser.close();
  console.log(results.join("\n"));
})().catch((e) => { console.log(results.join("\n")); console.error("ABBRUCH:", e.message); process.exit(1); });

