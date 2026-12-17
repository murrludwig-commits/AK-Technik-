/* eslint-disable @typescript-eslint/no-require-imports */
// Browsertest Phase 1b: Zwei-Faktor-Anmeldung und PIN-Sperre. Braucht das Testkonto e2e-2fa@test.invalid (aktiv, Mitglied).
const { chromium } = require("playwright");
const crypto = require("node:crypto");
const BASE = process.env.BASE ?? "http://localhost:3123";
const results = [];
const check = (name, cond) => { results.push(`${cond ? "OK  " : "FEHL"} ${name}`); if (!cond) process.exitCode = 1; };

function base32(s) {
  const a = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; let bits = "";
  for (const c of s.replace(/=+$/, "").toUpperCase()) bits += a.indexOf(c).toString(2).padStart(5, "0");
  const out = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}
function totp(secret, offset = 0) {
  const counter = Math.floor(Date.now() / 30000) + offset; const buf = Buffer.alloc(8); buf.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac("sha1", base32(secret)).update(buf).digest(); const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, "0");
}
async function login(p) {
  await p.goto(`${BASE}/anmelden`);
  await p.getByLabel("E-Mail-Adresse").fill("e2e-2fa@test.invalid");
  await p.getByLabel("Passwort").fill("Testpasswort123");
  await p.getByRole("button", { name: "Anmelden", exact: true }).click();
}

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext();
  const p = await ctx.newPage();
  await login(p);
  await p.waitForURL(`${BASE}/`);
  check("Anmeldung ohne 2FA direkt zur Startseite", p.url() === `${BASE}/`);

  await p.goto(`${BASE}/profil/sicherheit`);
  await p.getByRole("button", { name: "Zwei-Faktor-Anmeldung einrichten" }).click();
  const secretEl = p.locator("code").first();
  await secretEl.waitFor();
  const secret = (await secretEl.textContent()).trim();
  check("QR-Code und Schlüssel angezeigt", secret.length >= 16 && (await p.getByAltText("QR-Code für die Authenticator-App").isVisible()));
  await p.getByLabel("Code aus der App").fill("000000");
  await p.getByRole("button", { name: "Bestätigen" }).click();
  await p.getByText("Der Code stimmt nicht").waitFor();
  check("Falscher Code abgelehnt", true);
  await p.getByLabel("Code aus der App").fill(totp(secret));
  await p.getByRole("button", { name: "Bestätigen" }).click();
  await p.getByText("Eingerichtet!").waitFor();
  await p.reload();
  check("Status zeigt 2FA an", await p.getByText(/eingerichtet am/).isVisible());

  // Neue Anmeldung in frischem Browser → Code verlangt
  const ctx2 = await b.newContext();
  const p2 = await ctx2.newPage();
  await login(p2);
  await p2.waitForURL(`${BASE}/anmelden/code`);
  check("Neue Anmeldung verlangt den Code", p2.url().endsWith("/anmelden/code"));
  await p2.goto(`${BASE}/inventar`);
  await p2.waitForURL(/anmelden\/code/);
  check("Ohne Code keine App-Seiten", p2.url().endsWith("/anmelden/code"));
  await p2.getByRole("textbox", { name: "Code" }).fill("123456");
  await p2.getByRole("button", { name: "Bestätigen" }).click();
  await p2.getByText("Der Code stimmt nicht").waitFor();
  check("Falscher Anmeldecode abgelehnt", true);
  await p2.getByRole("textbox", { name: "Code" }).fill(totp(secret));
  await p2.getByRole("button", { name: "Bestätigen" }).click();
  await p2.waitForURL(`${BASE}/`);
  await p2.goto(`${BASE}/inventar`);
  check("Mit Code wieder voller Zugriff", p2.url().endsWith("/inventar") && !(await p2.getByText("Keine Berechtigung").isVisible().catch(() => false)));

  // PIN-Sperre
  await p2.goto(`${BASE}/profil/sicherheit`);
  await p2.getByLabel("PIN (4–8 Ziffern)").fill("1111");
  await p2.getByLabel("PIN wiederholen").fill("1111");
  await p2.getByRole("button", { name: "PIN einrichten" }).click();
  await p2.getByText("zu leicht zu erraten").waitFor();
  check("Einfache PIN abgelehnt", true);
  await p2.getByLabel("PIN (4–8 Ziffern)").fill("4826");
  await p2.getByLabel("PIN wiederholen").fill("4826");
  await p2.getByRole("button", { name: "PIN einrichten" }).click();
  await p2.getByText("PIN gespeichert").waitFor();
  await p2.evaluate(() => localStorage.setItem("ak-letzte-aktivitaet", String(Date.now() - 60 * 60 * 1000)));
  await p2.goto(`${BASE}/`);
  await p2.getByRole("dialog", { name: "AK Technik Center ist gesperrt" }).waitFor();
  check("App nach Inaktivität gesperrt", true);
  await p2.getByLabel("PIN").fill("0000");
  await p2.getByRole("button", { name: "Entsperren" }).click();
  await p2.getByText("Falsche PIN. Noch 4").waitFor();
  check("Falsche PIN mit Restversuchen", true);
  await p2.getByLabel("PIN").fill("4826");
  await p2.getByRole("button", { name: "Entsperren" }).click();
  await p2.getByRole("dialog").waitFor({ state: "detached" });
  check("Richtige PIN entsperrt", true);

  console.log(results.join("\n"));
  await b.close();
})().catch((e) => { console.log(results.join("\n")); console.error("ABBRUCH:", e.message); process.exit(1); });
