/* eslint-disable @typescript-eslint/no-require-imports */
// Browsertest: Schon besuchte Seiten öffnen sich aus dem Zwischenspeicher (keine neue Serveranfrage),
// nach dem Abmelden ist der Speicher leer. Braucht Konto e2e-cache@test.invalid (Passwort CacheTest-2026!).
const { chromium } = require("playwright");
const BASE = process.env.BASE ?? "http://localhost:3123";
const results = [];
(async () => {
  const check = (name, ok, extra = "") => { results.push(`${ok ? "OK " : "FEHLER"} ${name}${ok ? "" : ` → ${String(extra).slice(0, 300)}`}`); if (!ok) throw new Error(name); };
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 420, height: 900 } });
  const rsc = [];
  page.on("request", (r) => { const h = r.headers(); if (h["rsc"] === "1" && !h["next-router-prefetch"]) rsc.push(new URL(r.url()).pathname); });
  await page.goto(`${BASE}/anmelden`);
  await page.getByLabel("E-Mail-Adresse").fill("e2e-cache@test.invalid");
  await page.getByLabel("Passwort").fill("CacheTest-2026!");
  await page.getByRole("button", { name: "Anmelden", exact: true }).click();
  await page.waitForURL((u) => u.pathname === "/", { timeout: 20000 });
  const nav = (href) => page.locator(`nav a[href="${href}"]`).first();
  const go = async (href) => { await nav(href).click(); await page.waitForURL((u) => u.pathname === href, { timeout: 15000, waitUntil: "commit" }); await page.waitForTimeout(1200); };
  await page.waitForTimeout(1500);
  const target = await page.locator("nav a[href^='/']").evaluateAll((as) => as.map((a) => a.getAttribute("href")).find((h) => h && h !== "/" && !h.startsWith("/ki")));
  check("Leiste hat eine zweite Seite", !!target, target);
  await go(target);
  await go("/");
  const before = rsc.length;
  await go(target);
  check(`Zweiter Besuch von ${target} ohne neue Serveranfrage`, rsc.slice(before).filter((p) => p === target).length === 0, rsc.slice(before).join(","));
  await page.goto(`${BASE}/profil`);
  await page.getByRole("button", { name: /Abmelden/ }).first().click();
  await page.waitForURL((u) => u.pathname.startsWith("/anmelden"), { timeout: 15000 });
  await page.goBack().catch(() => {});
  await page.goto(`${BASE}/`);
  check("Nach Abmelden keine gespeicherte Seite", page.url().includes("/anmelden"), page.url());
  await browser.close();
  console.log(results.join("\n"));
})().catch((e) => { console.log(results.join("\n")); console.error("ABBRUCH:", e.message); process.exit(1); });
