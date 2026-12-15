// Gemeinsame Hilfe für Browsertests: Die untere Leiste zeigt nur 4 angeheftete
// Bereiche, alle weiteren liegen im „Mehr“-Blatt. navNames liest beides aus.
const BAR = 'nav[aria-label="Hauptnavigation"]';

async function navNames(page) {
  const bar = await page.locator(`${BAR} a`).allTextContents();
  await page.locator(`${BAR} button[aria-controls="mehr-blatt"]`).click();
  await page.locator('#mehr-blatt').waitFor();
  const more = await page.locator('#mehr-blatt a').allTextContents();
  await page.keyboard.press('Escape');
  await page.locator('#mehr-blatt').waitFor({ state: 'detached' });
  return [...bar, ...more].map((t) => t.trim());
}

/** Öffnet einen Bereich, egal ob er in der Leiste oder im „Mehr“-Blatt liegt. */
async function openNav(page, name) {
  const inBar = page.locator(BAR).getByRole('link', { name, exact: true });
  if (await inBar.count()) return inBar.click();
  await page.locator(`${BAR} button[aria-controls="mehr-blatt"]`).click();
  await page.locator('#mehr-blatt').getByRole('link', { name, exact: true }).click();
}

module.exports = { navNames, openNav, BAR };
