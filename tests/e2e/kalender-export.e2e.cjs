/* eslint-disable @typescript-eslint/no-require-imports */
// Browsertest Kalender: Export (PNG, Word, Druck), öffentlicher Kalender mit Freigabe, persönliches Abo.
// Braucht: Admin e2e-kal@test.invalid (Passwort KalTest-2026!), Termine „KX-Weihnachtskonzert“ (Aula, Notiz) und „KX-Interne Probe“, EVENT=Id des Konzerts.
const { chromium } = require("playwright");
const fs = require("fs");
const BASE = process.env.BASE ?? "http://localhost:3123";
const EVENT = process.env.EVENT;
const results = [];
(async () => {
  const check = (name, ok, extra = "") => { results.push(`${ok ? "OK " : "FEHLER"} ${name}${ok ? "" : ` → ${String(extra).slice(0, 300)}`}`); if (!ok) throw new Error(name); };
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/anmelden`);
  await page.getByLabel("E-Mail-Adresse").fill("e2e-kal@test.invalid");
  await page.getByLabel("Passwort").fill("KalTest-2026!");
  await page.getByRole("button", { name: "Anmelden", exact: true }).click();
  await page.waitForURL((u) => u.pathname === "/", { timeout: 20000 });

  // Export-Seite über den Kalender öffnen
  await page.goto(`${BASE}/kalender`);
  await page.getByRole("link", { name: "Exportieren" }).click();
  await page.waitForURL(/\/kalender\/export/, { timeout: 15000, waitUntil: "commit" });
  await page.locator(".print-month__table").waitFor();
  check("Vorschau enthält Termin", (await page.locator(".print-month__table").innerText()).includes("KX-Weihnachtskonzert"));

  let dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "Bild (PNG)" }).click();
  let file = await (await dl).path();
  const png = fs.readFileSync(file);
  check("PNG-Datei mit 1600 px Breite", png.subarray(1, 4).toString() === "PNG" && png.readUInt32BE(16) === 1600, `${png.length} Bytes`);

  dl = page.waitForEvent("download");
  await page.getByRole("link", { name: "Word (.docx)" }).click();
  const d2 = await dl;
  file = await d2.path();
  const docx = fs.readFileSync(file);
  const unzip = require("child_process").execFileSync("unzip", ["-p", file, "word/document.xml"]).toString();
  check("Word-Datei (.docx) mit Termin", docx.subarray(0, 2).toString() === "PK" && d2.suggestedFilename().endsWith(".docx") && unzip.includes("KX-Weihnachtskonzert"), d2.suggestedFilename());

  await page.emulateMedia({ media: "print" });
  check("Druckansicht: Kopfbereich ausgeblendet, Tabelle sichtbar", !(await page.locator("header.page-header.no-print").isVisible()) && (await page.locator(".print-month__table").isVisible()));
  await page.emulateMedia({ media: "screen" });

  // Öffentlicher Kalender: erst nach Freigabe sichtbar, ohne interne Notiz
  const anon = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const pub = await anon.newPage();
  await pub.goto(`${BASE}/termine`);
  await pub.getByRole("heading", { name: "Termine" }).waitFor();
  check("Öffentlich ohne Anmeldung erreichbar, Termin noch verborgen", !(await pub.locator("body").innerText()).includes("KX-Weihnachtskonzert") && pub.url().includes("/termine"));
  await page.goto(`${BASE}/kalender/${EVENT}`);
  await page.getByRole("button", { name: "Öffentlich zeigen" }).click();
  await page.getByText("Öffentlich im Kalender").waitFor({ timeout: 15000 });
  check("Admin gibt Termin frei", true);
  await pub.reload();
  await pub.getByText("KX-Weihnachtskonzert").waitFor({ timeout: 15000 });
  const body = await pub.locator("body").innerText();
  check("Öffentlich: Termin mit Ort, ohne Notiz und ohne nicht freigegebenen Termin", body.includes("Aula") && !body.includes("Interne Notiz") && !body.includes("KX-Interne Probe"), body.slice(0, 300));

  // Abo-Link
  await page.goto(`${BASE}/kalender/abo`);
  await page.getByRole("button", { name: "Abo-Link erstellen" }).click();
  const input = page.locator("#feed-url");
  await input.waitFor({ timeout: 15000 });
  const url = await input.inputValue();
  check("Abo-Link erzeugt", /\/abo\/[0-9a-f]{48}\.ics$/.test(url), url);
  const r1 = await anon.request.get(url);
  const ics = await r1.text();
  check("Abo liefert Kalender ohne Anmeldung (mit internem Termin)", r1.ok() && ics.startsWith("BEGIN:VCALENDAR") && ics.includes("KX-Interne Probe") && ics.includes("REFRESH-INTERVAL"), ics.slice(0, 200));
  page.once("dialog", (d) => d.accept());
  await page.reload();
  await page.getByText("Aktiver Link seit").waitFor();
  await page.getByRole("button", { name: "Neuen Abo-Link erstellen" }).click();
  await input.waitFor({ timeout: 15000 });
  const url2 = await input.inputValue();
  const old = await (await anon.request.get(url)).text();
  check("Neuer Link macht den alten ungültig", url2 !== url && !old.includes("KX-") && (await (await anon.request.get(url2)).text()).includes("KX-Interne Probe"));
  const bad = await anon.request.get(`${BASE}/abo/kaputt.ics`);
  check("Ungültiger Abo-Link → 404", bad.status() === 404, String(bad.status()));
  await pub.screenshot({ path: process.env.SHOT ?? "termine.png" });
  await browser.close();
  console.log(results.join("\n"));
})().catch((e) => { console.log(results.join("\n")); console.error("ABBRUCH:", e.message); process.exit(1); });
