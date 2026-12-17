/* eslint-disable @typescript-eslint/no-require-imports */
// Browsertest Phase 11: echter Videoanruf zwischen zwei Browsern (simulierte Kamera und Mikrofon).
// Braucht die Testkonten e2e-tel-a@test.invalid (Anna) und e2e-tel-b@test.invalid (Ben) mit einem Einzelchat.
const { chromium } = require("playwright");
const BASE = process.env.BASE ?? "http://localhost:3123";
const CHAT = process.env.CHAT_ID;
(async () => {
  const results = [];
  const check = (name, ok) => { results.push(`${ok ? "OK " : "FEHLER"} ${name}`); if (!ok) throw new Error(name); };
  const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
  const login = async (email) => {
    const ctx = await browser.newContext({ permissions: ["microphone", "camera"] });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/anmelden`);
    await page.getByLabel("E-Mail-Adresse").fill(email);
    await page.getByLabel("Passwort").fill("Telefontest-2026!");
    await page.getByRole("button", { name: "Anmelden", exact: true }).click();
    await page.waitForURL((u) => u.pathname === "/", { timeout: 20000 });
    return page;
  };
  const anna = await login("e2e-tel-a@test.invalid");
  const ben = await login("e2e-tel-b@test.invalid");
  await ben.goto(`${BASE}/anrufe`);
  await ben.getByRole("heading", { name: "Erreichbarkeit" }).waitFor({ timeout: 20000 });
  check("Anrufe-Seite mit Status und Verlauf", true);

  await anna.goto(`${BASE}/chat/${CHAT}`);
  await anna.getByRole("button", { name: "Video" }).click();
  await anna.waitForURL(/\/anruf\//, { timeout: 20000, waitUntil: "commit" });
  check("Anna startet Videoanruf aus dem Chat", true);

  const dialog = ben.getByRole("alertdialog");
  await dialog.waitFor({ timeout: 20000 });
  check("Bei Ben klingelt es (Fenster mit Annehmen/Ablehnen)", (await dialog.innerText()).includes("Videoanruf von Anna"));
  await dialog.getByRole("button", { name: "Annehmen" }).click();
  await ben.waitForURL(/\/anruf\//, { timeout: 20000, waitUntil: "commit" });

  // Warten, bis beide Seiten ein echtes Videobild der anderen Person bekommen
  const hasRemoteVideo = (page) => page.waitForFunction(() => {
    const v = document.querySelector(".call__tile video");
    return v && v.videoWidth > 0 && !v.paused;
  }, null, { timeout: 30000 });
  await hasRemoteVideo(anna);
  await hasRemoteVideo(ben);
  check("Direkte Verbindung steht: Anna sieht Bens Video", true);
  check("Ben sieht Annas Video", (await ben.locator(".call__tile figcaption").innerText()).includes("verbunden"));
  await anna.screenshot({ path: process.env.SHOT ?? "anruf.png" });

  await ben.getByRole("button", { name: "Stumm" }).click();
  check("Stummschalten", await ben.getByRole("button", { name: "Ton an" }).isVisible());

  await ben.getByRole("button", { name: "Auflegen" }).click();
  await anna.getByText("Anruf beendet").waitFor({ timeout: 20000 });
  check("Ben legt auf → bei Anna endet der Anruf", true);

  await anna.goto(`${BASE}/anrufe`);
  check("Anruf steht im Verlauf", (await anna.locator(".call-history li").first().innerText()).includes("Ausgehend"));
  await browser.close();
  console.log(results.join("\n"));
})().catch((e) => { console.error("ABBRUCH:", e.message); process.exit(1); });
