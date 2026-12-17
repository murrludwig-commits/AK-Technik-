/* eslint-disable @typescript-eslint/no-require-imports */
// Browsertest: AK Info im Befehlsmodus merkt sich Angaben aus mehreren Nachrichten eines Chats.
// Braucht das Testkonto e2e-ki@test.invalid (Administrator, Passwort KiTest-2026!xy).
const { chromium } = require("playwright");
const BASE = process.env.BASE ?? "http://localhost:3123";
(async () => {
  const results = [];
  const check = (name, ok) => { results.push(`${ok ? "OK " : "FEHLER"} ${name}`); if (!ok) throw new Error(name); };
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
  const answers = async () => ((await panel.innerText()).match(/Bisher weiß ich|Ich habe Folgendes verstanden|brauche ich noch/g) ?? []).length;
  async function say(text) {
    const before = await answers();
    await box.fill(text);
    await panel.getByRole("button", { name: "Senden" }).click();
    for (let i = 0; i < 60 && (await answers()) <= before; i++) await page.waitForTimeout(500);
    await page.waitForTimeout(300);
    const all = await panel.innerText();
    return all.slice(all.lastIndexOf(text));
  }
  let t = await say("am Freitag");
  check("„am Freitag“ → Notiert", t.includes("Notiert"));
  t = await say("um 18 Uhr");
  check("„um 18 Uhr“ → merkt sich Datum und Uhrzeit", t.includes("Uhrzeit: 18:00") && /Datum: Freitag/.test(t));
  await say("Name: Frühlingskonzert");
  await say("Ort ist die Aula");
  t = await say("wir brauchen 2 Mikrofone");
  check("Alles gesammelt – Hinweis „Leg das an“", t.includes("Alles Nötige ist da"));
  t = await say("Erstelle jetzt einen Auftrag aus den Infos");
  check("Vorschlag enthält Name, Ort und Uhrzeit aus früheren Nachrichten", t.includes("Frühlingskonzert") && t.includes("Ort: Aula") && /18:00/.test(t));
  await page.screenshot({ path: process.env.SHOT ?? "ki.png" });
  await browser.close();
  console.log(results.join("\n"));
})().catch((e) => { console.error("ABBRUCH:", e.message); process.exit(1); });
