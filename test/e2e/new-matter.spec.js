// A new matter starts as plain records, with Today on top: jot a note (Testify) and punch the clock (Work hours)
// with no window to open. A lawsuit is one choice away, and that choice is what the next new matter starts as.
const { test, expect, openApp } = require("./helpers");

test("a new matter is records first; choosing a lawsuit brings the court tools and is remembered", async ({ page }) => {
  await openApp(page, { newMatter: "default" });
  await page.evaluate(() => setWorkspaceTab("overview"));
  expect(await page.evaluate(() => [MatterType.of(caseData), document.body.dataset.matter])).toEqual(["personal", "personal"]);
  await expect(page.locator("#workspace h2, #workspace .workspace-title").first()).toContainText("Records workspace");
  await expect(page.locator("#caseBoardBtn")).toBeHidden();
  await expect(page.locator('[data-workspace-tab-btn="discovery"], .workspace-tab[data-tab="discovery"]').first()).toBeHidden();
  // Records first in the chooser, the lawsuit last
  expect(await page.locator("#gettingStartedKinds button").evaluateAll(b => b.map(x => x.querySelector("strong")?.textContent.replace("✓", "").trim() || x.textContent.trim().split("\n")[0]))).toEqual(
    expect.arrayContaining([expect.stringMatching(/^Personal records/)]));
  const kinds = await page.locator("#gettingStartedKinds button").allInnerTexts();
  expect(kinds[0]).toMatch(/^Personal records/);
  expect(kinds[kinds.length - 1]).toMatch(/^A lawsuit or court case/);
  // Today sits above the getting-started steps
  const today = await page.locator("#recordsToday").boundingBox(), start = await page.locator("#gettingStarted").boundingBox();
  expect(today.y).toBeLessThan(start.y);

  await page.locator("#gettingStartedKinds button", { hasText: "A lawsuit or court case" }).click();
  expect(await page.evaluate(() => [MatterType.of(caseData), localStorage.getItem("opencase.newMatterType")])).toEqual(["lawsuit", "lawsuit"]);
  await expect(page.locator("#caseBoardBtn")).toBeVisible();
  await expect(page.locator("#recordsToday")).toBeHidden();
  expect(await page.evaluate(() => MatterType.of(createEmptyCase()))).toBe("lawsuit");
  // Undo takes the matter back to records
  await page.evaluate(() => setMatterType("farm"));
  expect(await page.evaluate(() => createEmptyCase().matterType)).toBe("farm");
});

test("Today: a note goes to Testify and the clock punches the Work hours log", async ({ page }) => {
  await openApp(page, { newMatter: "default" });
  await page.evaluate(() => setWorkspaceTab("overview"));
  await expect(page.locator("#recordsToday .rt-state")).toHaveText("Off the clock");
  // Nothing written: nothing saved
  await page.locator("#recordsToday").getByRole("button", { name: "Save note" }).click();
  expect(await page.evaluate(() => Testify.list(caseData).length)).toBe(0);

  await page.fill("#recordsTodayNote", "Paid the feed store $186.40\nDale said the hay comes Friday");
  await page.locator("#recordsToday").getByRole("button", { name: "Save note" }).click();
  await expect(page.locator("#recordsToday .rt-recent li")).toHaveCount(1);
  await expect(page.locator("#recordsToday .rt-recent li")).toContainText("Paid the feed store $186.40");
  await expect(page.locator("#recordsTodayNote")).toHaveValue("");
  const note = await page.evaluate(() => Testify.list(caseData)[0]);
  expect(note.text).toBe("Paid the feed store $186.40\nDale said the hay comes Friday");
  expect(note.sha256).toMatch(/^[0-9a-f]{64}$/);
  await expect(page.locator("#recordsToday")).toContainText("All notes (1)");

  await page.locator("#recordsToday").getByRole("button", { name: "Clock in" }).click();
  await expect(page.locator("#recordsToday .rt-state")).toContainText("On the clock since");
  await page.locator("#recordsToday").getByRole("button", { name: "Break", exact: true }).click();
  await expect(page.locator("#recordsToday .rt-state")).toContainText("On a break");
  await expect(page.locator("#recordsToday").getByRole("button", { name: "Back from break" })).toBeVisible();
  // The same minute can't hold in and out twice over; move the punches apart as a person's day would
  await page.evaluate(() => { const p = caseData.workClock.punches; p[0].at = p[0].at.slice(0, 11) + "08:00"; p[1].at = p[1].at.slice(0, 11) + "12:00"; WorkClock.addPunch(caseData, { at: p[1].at.slice(0, 11) + "12:30", punch: "back" }); WorkClock.addPunch(caseData, { at: p[1].at.slice(0, 11) + "16:30", punch: "out" }); renderRecordsHome(); });
  expect(await page.evaluate(() => caseData.workClock.punches.map(p => p.punch))).toEqual(["in", "break", "back", "out"]);
  expect(await page.evaluate(() => WorkClock.log(caseData).total)).toBe(8);
  // The buttons are big enough to press, and the draft survives a redraw
  for (const b of await page.locator("#recordsToday .rt-row .btn").all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(32);
  await page.fill("#recordsTodayNote", "half a thought");
  await page.evaluate(() => renderAll());
  await expect(page.locator("#recordsTodayNote")).toHaveValue("half a thought");
  // Undo takes back the last punch
  await page.waitForTimeout(1500);   // History takes an entry when the matter is saved
  await page.evaluate(() => todayStripPunch("in"));
  const n = await page.evaluate(() => caseData.workClock.punches.length);
  await page.waitForTimeout(1500);
  await expect(page.locator("#undoBtn")).toBeEnabled();
  await page.locator("#undoBtn").click();
  await expect.poll(() => page.evaluate(() => caseData.workClock.punches.length)).toBe(n - 1);
  if (process.env.SHOT) { await page.evaluate(() => { document.querySelectorAll(".toast").forEach(t => t.remove()); window.scrollTo(0, 0); }); await page.screenshot({ path: process.env.SHOT }); }
});
