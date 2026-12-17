/* eslint-disable @typescript-eslint/no-require-imports */
// Browsertest Packliste + dezente Etiketten.
// Braucht: Konto e2e-pack@test.invalid (Admin, Passwort PackTest-2026!), Auftrag „PK-Schulfest“ mit PK-Mischpult/-Beamer/-Kabeltrommel.
const { chromium } = require("playwright");
const BASE = process.env.BASE ?? "http://localhost:3123";
const ORDER = process.env.ORDER;
const results = [];
(async () => {
  const check = (name, ok, extra = "") => { results.push(`${ok ? "OK " : "FEHLER"} ${name}${ok ? "" : ` → ${String(extra).slice(0, 300)}`}`); if (!ok) throw new Error(name); };
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 420, height: 900 } });
  await page.goto(`${BASE}/anmelden`);
  await page.getByLabel("E-Mail-Adresse").fill("e2e-pack@test.invalid");
  await page.getByLabel("Passwort").fill("PackTest-2026!");
  await page.getByRole("button", { name: "Anmelden", exact: true }).click();
  await page.waitForURL((u) => u.pathname === "/", { timeout: 20000 });

  await page.goto(`${BASE}/auftraege/${ORDER}`);
  const card = page.locator("section", { has: page.locator("#h-geraete") });
  await card.waitFor();
  check("Packliste zeigt 0/3", (await card.innerText()).includes("0/3 eingepackt"), await card.innerText());
  await card.locator("li", { hasText: "PK-Mischpult" }).getByRole("button", { name: "Einpacken" }).click();
  await card.getByText("1/3 eingepackt").waitFor({ timeout: 15000 });
  check("Von Hand eingepackt (mit Name)", (await card.locator("li", { hasText: "PK-Mischpult" }).innerText()).includes("eingepackt von Paula Pack"));

  await card.getByRole("link", { name: "Per Scan abhaken" }).click();
  await page.waitForURL(/\/packliste$/, { timeout: 15000, waitUntil: "commit" });
  const box = page.getByLabel("Inventarnummer eingeben");
  await box.waitFor();
  const scan = async (code) => { await box.fill(code); await page.getByRole("button", { name: "Abhaken" }).click(); await page.waitForTimeout(1500); return page.getByRole("status").innerText(); };
  let t = await scan("PK-2");
  check("Scan PK-2 → eingepackt", t.includes("PK-Beamer") && t.includes("eingepackt ✓"), t);
  t = await scan("PK-1");
  check("Scan PK-1 (automatisch) → zurück", t.includes("zurückgebracht ✓"), t);
  t = await scan("PK-1");
  check("Doppelscan erkannt", t.includes("schon zurück"), t);
  t = await scan("PK-999");
  check("Unbekannter Code abgelehnt", t.includes("Unbekannter Code"), t);
  await page.locator(".segmented__opt", { hasText: "Einpacken" }).click();
  t = await scan("PK-3");
  check("Modus „Einpacken“", t.includes("PK-Kabeltrommel") && t.includes("eingepackt ✓"), t);

  await page.goto(`${BASE}/auftraege/${ORDER}`);
  await card.waitFor();
  t = await card.innerText();
  check("Auftrag zeigt 3/3 eingepackt · 1 zurück", t.includes("3/3 eingepackt · 1 zurück"), t);
  await page.screenshot({ path: process.env.SHOT1 ?? "pack1.png", fullPage: false });

  // Etiketten: dezentes A4-Format, Lage auf dem Bogen im Druck
  await page.goto(`${BASE}/inventar/etiketten?alle=1&format=dezent&start=6`);
  await page.locator(".label:not(.label--empty)").first().waitFor();
  check("Dezent ohne Gerätename", !(await page.locator(".labels").first().innerText()).includes("PK-Mischpult") && (await page.locator(".labels").first().innerText()).includes("PK-1"));
  await page.emulateMedia({ media: "print" });
  const pos = await page.evaluate(() => {
    const mm = (px) => Math.round((px / 96) * 25.4 * 10) / 10;
    const cells = [...document.querySelectorAll(".labels--dezent .label")];
    const r0 = cells[0].getBoundingClientRect(); const r2 = cells[2].getBoundingClientRect(); const r5 = cells[5].getBoundingClientRect();
    const sheet = document.querySelector(".labels--dezent").getBoundingClientRect();
    return { x0: mm(r0.left - sheet.left), y0: mm(r0.top - sheet.top), w: mm(r0.width), h: mm(r0.height), x2: mm(r2.left - sheet.left), y5: mm(r5.top - sheet.top), empty: cells[0].classList.contains("label--empty") };
  });
  check("Druck: erstes Feld bei 4,65/10,7 mm, 38,1 × 21,2 mm", Math.abs(pos.x0 - 4.7) < 0.3 && Math.abs(pos.y0 - 10.7) < 0.3 && Math.abs(pos.w - 38.1) < 0.3 && Math.abs(pos.h - 21.2) < 0.3, JSON.stringify(pos));
  check("Druck: Raster stimmt (Spalte 3, Zeile 2), Startfeld 6", Math.abs(pos.x2 - 85.9) < 0.4 && Math.abs(pos.y5 - 31.9) < 0.4 && pos.empty, JSON.stringify(pos));
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  const pages = (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) || []).length;
  check("PDF hat eine Seite pro Bogen", pages === 1, `Seiten: ${pages}`);
  await page.emulateMedia({ media: "screen" });
  await page.setViewportSize({ width: 900, height: 1200 });
  await page.screenshot({ path: process.env.SHOT2 ?? "pack2.png" });
  require("fs").writeFileSync(process.env.PDF ?? "etiketten.pdf", pdf);
  await browser.close();
  console.log(results.join("\n"));
})().catch((e) => { console.log(results.join("\n")); console.error("ABBRUCH:", e.message); process.exit(1); });
