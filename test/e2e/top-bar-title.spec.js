const { test, expect, openApp } = require("./helpers");

// At a laptop's width the status chips squeezed the matter's name to nothing, and its tag sat on top of them
test("the matter's name keeps its room in the top bar, and the records home reads dates as dates", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openApp(page);
  await page.evaluate(async () => { await loadSampleMatter("farm"); });
  await expect(page.locator("#matterTitle")).toHaveText(/MacDonald Family Farm/);
  const box = async sel => page.locator(sel).first().boundingBox();
  const title = await box("#matterTitle"), heading = await box(".app-bar .matter-heading"), status = await box(".app-bar-status"), lang = await box("#languageSelect");
  expect(title.width).toBeGreaterThan(120);
  expect(heading.x + heading.width).toBeLessThanOrEqual(status.x + 1);   // the chips start after the heading, not on it
  expect(lang.width).toBeGreaterThan(70);
  await expect(page.locator("#recordsHome")).toContainText(/due [A-Z][a-z]{2} \d{1,2}, 20\d\d/);
  await expect(page.locator("#recordsHome")).not.toContainText(/\d{4}-\d{2}-\d{2}/);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, clip: { x: 0, y: 0, width: 1280, height: 420 } });
});
