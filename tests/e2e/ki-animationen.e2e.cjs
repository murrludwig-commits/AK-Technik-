/* eslint-disable @typescript-eslint/no-require-imports */
// Browsertest AK-Info-Animationen: verspielt für Schüler, dezent für Lehrer, keine bei „Bewegung reduzieren“.
// Braucht: e2e-ani-s@ (Schüler Sam) und e2e-ani-l@ (Lehrerin Lena), Passwort AniTest-2026!.
const { chromium } = require("playwright");
const BASE = process.env.BASE ?? "http://localhost:3123";
const results = [];
(async () => {
  const check = (name, ok, extra = "") => { results.push(`${ok ? "OK " : "FEHLER"} ${name}${ok ? "" : ` → ${String(extra).slice(0, 300)}`}`); if (!ok) throw new Error(name); };
  const browser = await chromium.launch();
  async function login(email, reducedMotion = "no-preference") {
    const ctx = await browser.newContext({ viewport: { width: 420, height: 900 }, reducedMotion });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/anmelden`);
    await page.getByLabel("E-Mail-Adresse").fill(email);
    await page.getByLabel("Passwort").fill("AniTest-2026!");
    await page.getByRole("button", { name: "Anmelden", exact: true }).click();
    await page.waitForURL((u) => u.pathname === "/", { timeout: 20000 });
    await page.locator(".ak-bubble").waitFor({ timeout: 15000 });
    return page;
  }
  const anim = (page, sel) => page.locator(sel).first().evaluate((el) => getComputedStyle(el).animationName);

  // Schüler: verspielt
  const s = await login("e2e-ani-s@test.invalid");
  check("Schüler: Stil „verspielt“", (await s.evaluate(() => document.documentElement.dataset.aiMotion)) === "verspielt");
  check("Schüler: Sprechblase mit Leuchtring und Wackeln", (await anim(s, ".ak-bubble__halo")) === "ak-halo" && (await anim(s, ".ak-bubble svg")).includes("ak-wiggle"));
  await s.locator(".ak-bubble").click();
  await s.locator(".ak-panel").waitFor();
  check("Schüler: Fenster springt auf (Pop)", (await anim(s, ".ak-panel")) === "ak-panel-pop");
  await s.screenshot({ path: process.env.SHOT1 ?? "ani-s.png" });
  // Antwort abwarten: Nachricht gleitet von links herein
  await s.locator(".ak-panel textarea, .ak-panel input[type=text]").first().fill("Welche Termine habe ich?");
  await s.locator(".ak-panel").getByRole("button", { name: "Senden" }).click();
  const typing = s.locator(".ai-typing");
  if (await typing.isVisible().catch(() => false)) {
    check("Schüler: „denkt nach“ mit Schimmer-Text", (await anim(s, ".ai-typing__text")) === "ai-shimmer");
  }
  await s.locator(".ai-msg--assistant").nth(0).waitFor({ timeout: 20000 });
  check("Schüler: Antwort gleitet von links herein", (await anim(s, ".ai-msg--assistant")) === "ai-msg-left");
  await s.locator(".ak-panel").getByRole("button", { name: "Schließen" }).click();
  check("Schüler: Schließen mit Ausblenden", await s.locator(".ak-panel.is-closing").count() === 1);
  await s.locator(".ak-panel").waitFor({ state: "detached", timeout: 3000 });
  check("Schüler: danach wieder Sprechblase", await s.locator(".ak-bubble").isVisible());

  // Lehrerin: dezent
  const l = await login("e2e-ani-l@test.invalid");
  check("Lehrerin: Stil „dezent“", (await l.evaluate(() => document.documentElement.dataset.aiMotion)) === "dezent");
  check("Lehrerin: kein Leuchtring, ruhiges Atmen", (await anim(l, ".ak-bubble__halo")) === "none" && (await anim(l, ".ak-bubble svg")) === "ak-breathe");
  await l.locator(".ak-bubble").click();
  await l.locator(".ak-panel").waitFor();
  check("Lehrerin: Fenster blendet sanft ein", (await anim(l, ".ak-panel")) === "ak-panel-in");

  // Bewegung reduzieren: keine Animation, sofort zu
  const r = await login("e2e-ani-s@test.invalid", "reduce");
  check("Bewegung reduziert: keine Animation an der Sprechblase", (await anim(r, ".ak-bubble svg")) === "none" && (await anim(r, ".ak-bubble__halo")) === "none");
  await r.locator(".ak-bubble").click();
  await r.locator(".ak-panel").waitFor();
  check("Bewegung reduziert: Fenster ohne Animation", (await anim(r, ".ak-panel")) === "none");
  await r.locator(".ak-panel").getByRole("button", { name: "Schließen" }).click();
  check("Bewegung reduziert: schließt sofort", (await r.locator(".ak-panel").count()) === 0);
  await browser.close();
  console.log(results.join("\n"));
})().catch((e) => { console.log(results.join("\n")); console.error("ABBRUCH:", e.message); process.exit(1); });
