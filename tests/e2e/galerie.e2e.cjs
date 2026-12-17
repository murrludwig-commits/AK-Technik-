/* eslint-disable @typescript-eslint/no-require-imports */
// Browsertest Fotogalerie: Hochladen (verkleinert), interne Sicht, Freigabe mit Einwilligung, öffentliche Galerie, Löschen.
// Braucht: e2e-gal-a@ (Admin) und e2e-gal-m@ (Mitglied), Passwort GalTest-2026!, FOTO=Pfad zu einem großen JPEG (3000×2000).
const { chromium } = require("playwright");
const BASE = process.env.BASE ?? "http://localhost:3123";
const FOTO = process.env.FOTO;
const results = [];
(async () => {
  const check = (name, ok, extra = "") => { results.push(`${ok ? "OK " : "FEHLER"} ${name}${ok ? "" : ` → ${String(extra).slice(0, 300)}`}`); if (!ok) throw new Error(name); };
  const browser = await chromium.launch();
  async function login(email) {
    const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/anmelden`);
    await page.getByLabel("E-Mail-Adresse").fill(email);
    await page.getByLabel("Passwort").fill("GalTest-2026!");
    await page.getByRole("button", { name: "Anmelden", exact: true }).click();
    await page.waitForURL((u) => u.pathname === "/", { timeout: 20000 });
    return page;
  }
  const loaded = (page, sel) => page.locator(sel).first().evaluate((img) => img.complete && img.naturalWidth > 0);

  const m = await login("e2e-gal-m@test.invalid");
  await m.goto(`${BASE}/galerie`);
  await m.getByLabel("Bildunterschrift (für alle Fotos dieses Uploads)").fill("GAL-Lichtaufbau");
  await m.locator('input[type="file"][accept="image/*"]').setInputFiles(FOTO);
  await m.getByText("hochgeladen", { exact: true }).waitFor({ timeout: 30000 });
  await m.locator(".gallery-card", { hasText: "GAL-Lichtaufbau" }).waitFor({ timeout: 15000 });
  await m.waitForTimeout(800);
  check("Mitglied lädt Foto hoch, Vorschau erscheint", await loaded(m, '.gallery-card img[alt="GAL-Lichtaufbau"]'));
  const full = await m.locator(".gallery-card", { hasText: "GAL-Lichtaufbau" }).locator("a").first().getAttribute("href");
  const dims = await m.evaluate(async (u) => { const r = await fetch(u); const b = await r.blob(); const bmp = await createImageBitmap(b); return { w: bmp.width, h: bmp.height, type: b.type, size: b.size }; }, full);
  check("Gespeichertes Bild verkleinert auf 2048 px (JPEG)", dims.w === 2048 && dims.h === 1365 && dims.type === "image/jpeg", JSON.stringify(dims));
  check("Mitglied sieht keinen Freigabe-Knopf", (await m.getByRole("button", { name: "Öffentlich freigeben" }).count()) === 0);

  const anon = await (await browser.newContext()).newPage();
  await anon.goto(`${BASE}/fotos`);
  await anon.getByRole("heading", { name: "Fotos" }).waitFor();
  check("Öffentliche Galerie zeigt internes Foto nicht", !(await anon.locator("body").innerText()).includes("GAL-Lichtaufbau"));
  const path = new URL(full).pathname.split("/object/sign/gallery/")[1];
  const anonSign = await anon.evaluate(async ([base, key, p]) => {
    const r = await fetch(`${base}/storage/v1/object/sign/gallery/${p}`, { method: "POST", headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ expiresIn: 60 }) });
    return r.status;
  }, [process.env.SB_URL, process.env.SB_KEY, path]);
  check("Besucher können für interne Fotos keinen Link erzeugen", anonSign >= 400, String(anonSign));

  const a = await login("e2e-gal-a@test.invalid");
  await a.goto(`${BASE}/galerie`);
  const card = a.locator(".gallery-card", { hasText: "GAL-Lichtaufbau" });
  await card.waitFor();
  await card.getByRole("button", { name: "Öffentlich freigeben" }).click();
  await a.waitForTimeout(800);
  check("Ohne Einwilligungs-Häkchen keine Freigabe", (await card.locator(".chip--ok", { hasText: "öffentlich" }).count()) === 0);
  await card.getByLabel(/eingewilligt/).check();
  await card.getByRole("button", { name: "Öffentlich freigeben" }).click();
  await card.locator(".gallery-card__badge").waitFor({ timeout: 15000 });
  check("Admin gibt mit Einwilligung frei", true);

  await anon.reload();
  await anon.locator('.gallery-card img[alt="GAL-Lichtaufbau"]').waitFor({ timeout: 15000 });
  await anon.waitForTimeout(800);
  check("Öffentliche Galerie zeigt freigegebenes Foto (Bild lädt)", await loaded(anon, '.gallery-card img[alt="GAL-Lichtaufbau"]'));
  await anon.screenshot({ path: process.env.SHOT ?? "fotos.png" });

  await m.goto(`${BASE}/galerie?filter=meine`);
  await m.locator(".gallery-card", { hasText: "GAL-Lichtaufbau" }).getByRole("button", { name: "Löschen" }).click();
  await m.getByText("Noch keine Fotos").waitFor({ timeout: 15000 });
  check("Mitglied löscht eigenes Foto", true);
  await anon.reload();
  check("Gelöschtes Foto ist öffentlich weg", !(await anon.locator("body").innerText()).includes("GAL-Lichtaufbau"));
  await browser.close();
  console.log(results.join("\n"));
})().catch((e) => { console.log(results.join("\n")); console.error("ABBRUCH:", e.message); process.exit(1); });
