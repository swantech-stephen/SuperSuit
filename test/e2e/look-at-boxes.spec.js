// look_at_screen gives the boxes of the window on top with what is typed in each, so an assistant can help fill
// the window in: labels, values, empty ones, choices, and the page an amount is pinned to.
const { test, expect, openApp } = require("./helpers");

test("look_at_screen lists the open window's boxes, what is in them and where a pinned amount came from", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await openApp(page);
  await page.evaluate(async () => {
    startEmptyCase(); normalizeCaseData(); renderAll(); setPack("disputes", true);
    await handleFiles([new File(["E-ticket receipt\nFare paid: $412.00"], "receipt.txt", { type: "text/plain" })], "exhibits");
    saveCaseState(); openAirlineRefund();
  });
  const win = page.locator("dialog.app-dialog", { hasText: "Fare paid" }).first();
  await win.getByLabel("Fare paid").fill("412.00");
  await page.evaluate(() => { pinFieldSource(fieldSourceKey(document.activeElement), "412.00"); });
  await page.locator("dialog.app-dialog", { hasText: "Where this came from" }).getByRole("button", { name: "Pin this page" }).click();
  await expect(win.locator(".fs-chip.fs-pinned")).toHaveCount(1);

  const seen = await page.evaluate(async () => (await AgentTools.call("look_at_screen", {}, { run: ChatAgent.createRun("ask", { ...agentLimits() }), caseData, subagent: null, inPool: false, claimEdit: () => "no", fail: error => ({ result: { error } }) })).result);
  expect(seen.topWindow).toMatch(/Airline/);
  const fare = seen.boxes.find(b => b.label === "Fare paid");
  expect(fare).toEqual({ label: "Fare paid", value: "412.00", kind: "amount", from: "Exhibit 1, Pg 1" });
  // boxes nobody filled in are said to be empty, and nothing is listed twice
  expect(seen.boxes.filter(b => b.empty).length).toBeGreaterThan(2);
  expect(new Set(seen.boxes.map(b => b.label)).size).toBe(seen.boxes.length);
  expect(seen.boxes.length).toBeLessThanOrEqual(40);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  expect(seen.boxes.find(b => b.label === "Paid with")).toMatchObject({ empty: true, kind: "choice" });
});
