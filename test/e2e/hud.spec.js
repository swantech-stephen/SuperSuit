// The HUD (heads-up display): the strip along the bottom with the readings, a note box and the clock's next punch.
const { test, expect, openApp } = require("./helpers");

test("the HUD shows the readings, takes a note and a clock punch, opens a reading's window, and is remembered", async ({ page }) => {
  await openApp(page, { newMatter: "default" });
  await expect(page.locator("#hud")).toHaveCount(0);
  await page.locator("#hudBtn").click();
  const hud = page.locator("#hud");
  await expect(hud).toBeVisible();
  await expect(page.locator("#hudBtn")).toHaveAttribute("aria-pressed", "true");
  await expect(hud.locator(".hud-gauge")).toHaveCount(5);
  await expect(hud.locator('[data-gauge="clock"] .hud-value')).toHaveText("Off the clock");
  await expect(hud.locator('[data-gauge="notes"] .hud-value')).toHaveText("0");

  // a note: Enter saves it to Testify, the same note the Testify window keeps
  await hud.locator("#hudNote").fill("Hail on the north field, about 3 pm");
  await hud.locator("#hudNote").press("Enter");
  await expect(hud.locator('[data-gauge="notes"] .hud-value')).toHaveText("1");
  await expect(hud.locator("#hudNote")).toHaveValue("");
  expect(await page.evaluate(() => caseData.testify.map(n => n.text))).toEqual(["Hail on the north field, about 3 pm"]);

  // the clock: in, and the strip offers the next punches
  await hud.getByRole("button", { name: "Clock in" }).click();
  await expect(hud.locator('[data-gauge="clock"] .hud-value')).toContainText("On since");
  await expect(hud.locator('[data-gauge="clock"]')).toHaveClass(/is-on/);
  await expect(hud.getByRole("button", { name: "Clock out" })).toBeVisible();
  expect(await page.evaluate(() => WorkClock.read(caseData).punches.map(p => p.punch))).toEqual(["in"]);
  // the Today strip on the page shows the same clock
  await expect(page.locator("#recordsToday .rt-state")).toContainText("On the clock since");
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });

  // a reading opens its window
  await hud.locator('[data-gauge="clock"]').click();
  await expect(page.locator("dialog[open]")).toContainText(/hours/i);
  await page.keyboard.press("Escape");

  // remembered across a reload; Alt+H turns it off
  await page.waitForTimeout(1500); // the matter is saved a moment after a change
  await page.reload();
  await expect(page.locator("#hud")).toBeVisible();
  await expect(page.locator("#hud [data-gauge='clock'] .hud-value")).toContainText("On since");
  await page.keyboard.press("Alt+h");
  await expect(page.locator("#hud")).toHaveCount(0);
  await expect(page.locator("#hudBtn")).toHaveAttribute("aria-pressed", "false");
});

test("the HUD pops out into a window that stays on top, where the browser can, and works from there", async ({ page }) => {
  await openApp(page, { newMatter: "default" });
  await page.evaluate(() => toggleHud(true));
  const can = await page.evaluate(() => hudCanPopOut());
  await expect(page.locator('#hud [data-hud="pop"]')).toHaveCount(can ? 1 : 0);
  test.skip(!can, "this browser has no Document Picture-in-Picture");
  await page.locator('#hud [data-hud="pop"]').click();
  await page.waitForFunction(() => !!window.hudWindow && !!hudWindow.document.getElementById("hud"));
  await expect(page.locator("#hud")).toHaveCount(0);
  // the buttons in the other window act on this matter
  await page.evaluate(() => hudWindow.document.querySelector('[data-hud="punch"][data-arg="in"]').click());
  await page.waitForFunction(() => /On since/.test(hudWindow.document.querySelector('[data-gauge="clock"] .hud-value').textContent));
  expect(await page.evaluate(() => WorkClock.read(caseData).punches.length)).toBe(1);
  // Put back returns the strip to the page
  await page.evaluate(() => hudWindow.document.querySelector('[data-hud="dock"]').click());
  await expect(page.locator("#hud")).toBeVisible();
  expect(await page.evaluate(() => window.hudWindow)).toBeNull();
});

test("the agent's heads_up tool reads the same HUD and can put it on the screen", async ({ page }) => {
  await openApp(page, { newMatter: "default" });
  const out = await page.evaluate(async () => {
    const t = AgentTools.get ? AgentTools.get("heads_up") : AgentTools.list().find(x => x.name === "heads_up");
    return (await t.run({ show: true }, { caseData, subagent: false, claimEdit: () => "", fail: error => ({ result: { error } }) })).result;
  });
  expect(out.shown).toBe(true);
  expect(out.readings.map(r => r.reading)).toEqual(["Hours", "Next date", "Waiting on you", "Notes today", "Documents"]);
  await expect(page.locator("#hud")).toBeVisible();
});
