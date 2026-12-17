/* eslint-disable @typescript-eslint/no-require-imports */
// Gesamttest: meldet sich mit mehreren Rollen an und besucht alle erreichbaren Seiten und Links.
// Meldet Fehlerseiten, Abstürze, Browser-Fehler, kaputte Links und Menüpunkte ohne Berechtigung.
// Braucht die Testkonten e2e-gt-admin/-schueler/-lehrer@test.invalid (Passwort Gesamttest-2026!).
const { chromium } = require("playwright");
const BASE = process.env.BASE ?? "http://localhost:3123";
const START = ["/", "/chat", "/inventar", "/auftraege", "/kalender", "/aufgaben", "/erinnerungen", "/dateien", "/vorlagen",
  "/statistik", "/ausweis", "/benutzer", "/freischaltungen", "/system", "/profil", "/anrufe", "/ki", "/benachrichtigungen",
  "/aufgaben/teams", "/aufgaben/neu", "/auftraege/neu", "/inventar/neu", "/inventar/scan", "/inventar/etiketten", "/inventar/stammdaten",
  "/kalender/neu", "/vorlagen/neu", "/ausweis/pruefen", "/ausweis/verwaltung", "/ausweis/protokoll", "/ausweis/druck",
  "/benutzer/einladungen", "/benutzer/rollen", "/profil/sicherheit", "/profil/datenschutz", "/statistik/bericht",
  "/system/anpassung", "/system/backups", "/system/datenschutz", "/system/sicherheit", "/system/steuerung", "/ki/einstellungen"];
const SKIP = [/\/export/, /\/download/, /\/verlassen/, /\/ical/, /\/auth\//, /^\/anmelden/, /^\/aktivieren/, /^\/einrichtung/, /\?/];
const MAX = 140;

async function run(browser, email, role) {
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page = await ctx.newPage();
  const problems = [];
  let current = "";
  page.on("pageerror", (e) => problems.push(`${current}: Absturz im Browser: ${e.message.slice(0, 160)}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    if (/favicon|Failed to load resource: the server responded with a status of 40[134]|ERR_ABORTED|WebSocket|realtime/i.test(t)) return;
    problems.push(`${current}: Browser-Fehler: ${t.slice(0, 160)}`);
  });
  await page.goto(`${BASE}/anmelden`);
  await page.getByLabel("E-Mail-Adresse").fill(email);
  await page.getByLabel("Passwort").fill("Gesamttest-2026!");
  await page.getByRole("button", { name: "Anmelden", exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/anmelden"), { timeout: 20000 });

  const queue = [...START];
  const seen = new Set();
  const noAccess = [];
  let count = 0;
  while (queue.length && count < MAX) {
    const path = queue.shift();
    if (seen.has(path) || SKIP.some((r) => r.test(path))) continue;
    seen.add(path);
    count++;
    current = path;
    let res;
    try {
      res = await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => undefined);
    } catch (e) {
      problems.push(`${path}: lädt nicht (${e.message.split("\n")[0].slice(0, 100)})`);
      continue;
    }
    const status = res?.status() ?? 0;
    const finalPath = new URL(page.url()).pathname;
    const text = await page.locator("body").innerText().catch(() => "");
    if (status >= 500) problems.push(`${path}: Serverfehler ${status}`);
    if (/Etwas ist schiefgelaufen|Application error|Unhandled Runtime Error/.test(text)) problems.push(`${path}: Fehlerseite „Etwas ist schiefgelaufen“`);
    if (/Seite nicht gefunden/.test(text) && !/\/[0-9a-f-]{36}/.test(path)) problems.push(`${path}: Seite nicht gefunden (404)`);
    if (/Keine Berechtigung|Dafür fehlt dir die Berechtigung|Kein Zugriff/.test(text)) noAccess.push(path);
    if (finalPath !== path.split("?")[0] && !["/", "/profil/klasse"].includes(finalPath)) { /* Weiterleitung – ok */ }
    const links = await page.$$eval("a[href^='/']", (as) => as.map((a) => a.getAttribute("href")));
    for (const l of links) {
      const p = l.split("#")[0];
      if (p && !seen.has(p) && !queue.includes(p)) queue.push(p);
    }
  }
  // Menüpunkte unter „Mehr“, die zu „keine Berechtigung“ führen, wären ein Fehler
  await page.goto(`${BASE}/`);
  await page.getByRole("button", { name: "Mehr" }).click();
  const menu = await page.getByRole("dialog", { name: "Alle Bereiche" }).locator("a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  for (const m of menu) if (noAccess.includes(m)) problems.push(`${m}: steht im Menü, zeigt aber „keine Berechtigung“`);
  await ctx.close();
  return { role, count, problems: [...new Set(problems)], noAccess };
}

(async () => {
  const browser = await chromium.launch();
  const out = [];
  for (const [email, role] of [["e2e-gt-admin@test.invalid", "Admin"], ["e2e-gt-schueler@test.invalid", "Schüler"], ["e2e-gt-lehrer@test.invalid", "Lehrer"]]) {
    const r = await run(browser, email, role);
    out.push(r);
    console.log(`\n=== ${role}: ${r.count} Seiten besucht, ${r.problems.length} Probleme ===`);
    r.problems.forEach((p) => console.log("  - " + p));
    console.log(`  (ohne Berechtigung, erwartet je nach Rolle: ${r.noAccess.join(", ") || "keine"})`);
  }
  await browser.close();
  process.exit(out.some((r) => r.problems.length) ? 1 : 0);
})().catch((e) => { console.error("ABBRUCH:", e.message); process.exit(2); });
