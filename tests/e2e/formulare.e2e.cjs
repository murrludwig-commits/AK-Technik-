/* eslint-disable @typescript-eslint/no-require-imports */
// Formulartest: füllt auf jeder „Neu“-Seite die Pflichtfelder aus, speichert und prüft das Ergebnis.
// Braucht das Testkonto e2e-gt-admin@test.invalid (Administrator, Passwort Gesamttest-2026!).
const { chromium } = require("playwright");
const BASE = process.env.BASE ?? "http://localhost:3123";
const PAGES = ["/inventar/neu", "/auftraege/neu", "/aufgaben/neu", "/kalender/neu", "/vorlagen/neu"];

function tomorrow(h) {
  const d = new Date(Date.now() + 86400000);
  const p = (n) => String(n).padStart(2, "0");
  return { date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, dt: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(h)}:00` };
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 420, height: 900 } });
  const results = [];
  await page.goto(`${BASE}/anmelden`);
  await page.getByLabel("E-Mail-Adresse").fill("e2e-gt-admin@test.invalid");
  await page.getByLabel("Passwort").fill("Gesamttest-2026!");
  await page.getByRole("button", { name: "Anmelden", exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/anmelden"), { timeout: 20000 });

  for (const path of PAGES) {
    console.log("… " + path);
    await page.goto(`${BASE}${path}`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    // Vorlagen: zuerst eine Art wählen
    if (path === "/vorlagen/neu") {
      await page.locator("main a[href^='/vorlagen/neu?art=']").first().click();
      await page.waitForURL(/art=/, { timeout: 15000, waitUntil: "commit" });
      await page.waitForLoadState("networkidle").catch(() => undefined);
    }
    const form = page.locator("main form:visible").filter({ has: page.locator("button[type=submit]") }).first();
    const fields = await form.locator("input, select, textarea").all();
    for (const f of fields) {
      const info = await f.evaluate((el) => ({ tag: el.tagName, type: el.getAttribute("type") ?? "", name: el.getAttribute("name") ?? "", req: el.required, value: el.value, hidden: el.type === "hidden" || el.offsetParent === null }));
      if (info.hidden || info.type === "checkbox" || info.type === "radio" || info.type === "file") continue;
      const isEnd = /end|ende|bis|until/i.test(info.name);
      if (info.tag === "SELECT") {
        if (!info.value) {
          const opt = await f.evaluate((el) => [...el.options].find((o) => o.value && !o.disabled)?.value ?? "");
          if (opt) await f.selectOption(opt);
        }
        continue;
      }
      if (!info.req && !/start|ende|end|beginn/i.test(info.name)) continue;
      if (info.value && info.tag !== "TEXTAREA") continue;
      if (info.type === "datetime-local") await f.fill(tomorrow(isEnd ? 12 : 10).dt);
      else if (info.type === "date") await f.fill(tomorrow(10).date);
      else if (info.type === "time") await f.fill(isEnd ? "12:00" : "10:00");
      else if (info.type === "number") await f.fill("1");
      else if (info.type === "email") await f.fill("gt@test.invalid");
      else if (info.req) await f.fill(`GT-Formtest ${path.split("/")[1]}`);
    }
    const before = page.url();
    await form.locator("button[type=submit]").first().click();
    await page.waitForTimeout(4000);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    const after = page.url();
    const alert = await page.locator("[role=alert].notice--error").first().innerText().catch(() => "");
    const okNotice = await page.locator(".notice--ok").first().innerText().catch(() => "");
    const crashed = /Etwas ist schiefgelaufen/.test(await page.locator("body").innerText());
    const ok = !crashed && !alert && (after !== before || okNotice);
    results.push(`${ok ? "OK " : "FEHLER"} ${path} → ${crashed ? "Absturz" : alert ? `Fehlermeldung: ${alert}` : after !== before ? new URL(after).pathname : okNotice || "keine Reaktion"}`);
    if (!ok) await page.screenshot({ path: `${process.env.SHOTDIR ?? "."}/form-${path.split("/")[1]}.png`, fullPage: true });
  }
  await browser.close();
  console.log(results.join("\n"));
})().catch((e) => { console.error("ABBRUCH:", e.message); process.exit(1); });
