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

test("Today: this week, a day to a cell, and a clock-in can say what the work is", async ({ page }) => {
  await openApp(page, { newMatter: "default" });
  await page.evaluate(() => setWorkspaceTab("overview"));
  await expect(page.locator("#recordsToday .rt-day")).toHaveCount(7);
  await expect(page.locator("#recordsToday .rt-day.is-today")).toHaveCount(1);
  // A shift and two notes earlier this week (or today, when today starts the week)
  const day = await page.evaluate(async () => {
    const today = todayStripNow().slice(0, 10), first = CompanionApps.CLOCK.weekOf(today, 0);
    WorkClock.addShift(caseData, { day: first, start: "08:00", end: "15:30", breakMinutes: 30, job: "Fencing" });
    await addTestifyNote({ text: "Set 40 posts on the north line", at: `${first}T15:40` });
    await addTestifyNote({ text: "Ran out of staples", at: `${first}T16:00` });
    const before = new Date(`${first}T12:00:00Z`); before.setUTCDate(before.getUTCDate() - 3);
    await addTestifyNote({ text: "Ordered the wire", at: `${before.toISOString().slice(0, 10)}T09:00` });
    renderRecordsHome();
    return first;
  });
  const cell = page.locator("#recordsToday .rt-day").first();
  await expect(cell.locator(".rt-day-hours")).toHaveText("7 h");
  await expect(cell.locator(".rt-day-notes")).toHaveText("2 notes");
  await cell.click();
  const dlg = page.locator("dialog[open]");
  await expect(dlg).toContainText("Set 40 posts on the north line");
  await expect(dlg).not.toContainText("Ordered the wire");   // only that day's notes
  expect(day).toMatch(/^\d{4}-\d\d-\d\d$/);
  await dlg.getByRole("button", { name: "Close" }).last().click();

  await page.fill("#recordsTodayJob", "Hay delivery");
  await page.locator("#recordsToday").getByRole("button", { name: "Clock in" }).click();
  await expect(page.locator("#recordsToday .rt-job")).toHaveText("Hay delivery");
  expect(await page.evaluate(() => caseData.workClock.punches.filter(p => p.punch === "in").pop().job)).toBe("Hay delivery");
  if (process.env.SHOT2) { await page.evaluate(() => { document.querySelectorAll(".toast").forEach(t => t.remove()); window.scrollTo(0, 0); }); await page.screenshot({ path: process.env.SHOT2 }); }
  // On a phone the week still fits
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("the tour of a records matter shows Today and the records, not the court tools", async ({ page }) => {
  await openApp(page, { newMatter: "default" });
  await page.evaluate(() => setWorkspaceTab("overview"));
  await page.locator("#tourBtn").click();
  const bubble = page.locator(".guided-tour-bubble");
  const titles = [];
  for (let i = 0; i < 12; i++) {
    await expect(bubble).toBeVisible();
    titles.push((await bubble.locator("strong, h3, h4").first().innerText()).trim());
    const next = bubble.getByRole("button", { name: "Next" });
    if (!(await next.count())) break;
    await next.click();
  }
  expect(titles).toEqual(expect.arrayContaining(["Documents", "Today", "Your records", "Find anything", "From your phone"]));
  expect(titles.join(" ")).not.toMatch(/Case board|Your case/);
  await expect(bubble).not.toContainText(/complaint|discovery|court/i);
  // A lawsuit keeps its own tour
  await page.keyboard.press("Escape");
  await page.evaluate(() => setMatterType("lawsuit"));
  await page.locator("#tourBtn").click();
  await expect(bubble).toContainText("the complaint, the answer, discovery");
});
