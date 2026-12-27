const { test, expect, openApp } = require("./helpers");

// #1472: an amount or a date typed in a window can be pinned to the page it came from
test("pin an amount to its page: the chip offers, pins, survives a redraw, unpins; the agent tool too", async ({ page }) => {
  await openApp(page);
  await page.evaluate(async () => {
    startEmptyCase(); normalizeCaseData(); renderAll(); setPack("disputes", true);
    await handleFiles([new File(["E-ticket receipt\nFare paid: $412.00\nConfirmation QX7RLM"], "receipt.txt", { type: "text/plain" })], "exhibits");
    saveCaseState(); openAirlineRefund();
  });
  const win = page.locator("dialog.app-dialog", { hasText: "Fare paid" }).first();
  const fare = win.getByLabel("Fare paid");
  // nothing is offered until you are in the box
  await expect(win.locator(".fs-chip")).toHaveCount(0);
  await fare.fill("412.00");
  const chip = win.locator(".fs-chip");
  // the chip sits in the box's label but adds nothing to its name
  await expect(win.getByLabel("Fare paid", { exact: true })).toHaveCount(1);
  await expect(chip).toHaveAttribute("data-words", "Pin its page");
  await chip.click();
  const pick = page.locator("dialog.app-dialog", { hasText: "Where this came from" });
  await expect(pick).toContainText("Fare paid");
  await expect(pick.locator('[name="ref"] option')).toContainText(["Exhibit 1"]);
  // a page the document doesn't have is refused
  await pick.locator('[name="page"]').fill("7");
  await pick.getByRole("button", { name: "Pin this page" }).click();
  await expect(page.getByText("Exhibit 1 has 1 page.")).toBeVisible();
  expect(await page.evaluate(() => Object.keys(caseData.fieldSources || {}).length)).toBe(0);
  await fare.focus();
  await win.locator(".fs-chip").click();
  await page.locator("dialog.app-dialog", { hasText: "Where this came from" }).getByRole("button", { name: "Pin this page" }).click();
  await expect(win.locator(".fs-chip.fs-pinned")).toHaveAttribute("data-words", "Exhibit 1, Pg 1");
  const key = await page.evaluate(() => Object.keys(caseData.fieldSources)[0]);
  expect(key).toMatch(/: Fare paid$/);
  // typing elsewhere redraws the window; the pin is still shown, and the other boxes show no chip once left
  await win.getByLabel("Airline", { exact: true }).fill("Coastal Air");
  await win.getByLabel("Flight number").focus();
  await expect(win.locator(".fs-chip")).toHaveCount(1);
  await expect(win.locator(".fs-chip.fs-pinned")).toHaveAttribute("data-words", "Exhibit 1, Pg 1");
  // a new amount in a pinned box: the chip asks you to check the page, and pinning again clears it
  await fare.fill("431.50");
  await win.getByLabel("Flight number").focus();
  await expect(win.locator(".fs-chip.fs-stale")).toHaveAttribute("data-words", "Exhibit 1, Pg 1 (was 412.00: check)");
  await win.locator(".fs-chip.fs-stale").click();
  const recheck = page.locator("dialog.app-dialog", { hasText: "Where this came from" });
  await expect(recheck).toContainText("This was pinned when the box said 412.00");
  await recheck.getByRole("button", { name: "Cancel" }).click();
  await fare.fill("412.00");
  await win.getByLabel("Flight number").focus();
  await expect(win.locator(".fs-chip.fs-stale")).toHaveCount(0);
  // the agent: lists it in Ask mode, can't change it there, pins a date in Agent mode
  const call = (mode, args) => page.evaluate(async ([mode, args]) => {
    const run = ChatAgent.createRun(mode, { ...agentLimits() });
    return AgentTools.call("pin_source", args, { run, caseData, subagent: null, inPool: false, claimEdit: () => ChatAgent.claimEdit(run), fail: error => ({ result: { error } }) });
  }, [mode, args]);
  expect((await call("ask", {})).result.pins).toEqual([{ field: key, source: "Exhibit 1, Pg 1", value: "412.00" }]);
  const dateKey = key.replace("Fare paid", "Flight date");
  expect((await call("ask", { field: dateKey, document: "Exhibit 1", page: 1 })).result.error).toBeTruthy();
  expect((await call("agent", { field: dateKey, document: "Exhibit 1", page: 1 })).result).toEqual({ field: dateKey, source: "Exhibit 1, Pg 1" });
  await expect(win.locator(".fs-chip.fs-pinned")).toHaveCount(2);
  // unpin from the chip
  await win.getByLabel("Fare paid").locator("xpath=following-sibling::button[1]").click();
  const again = page.locator("dialog.app-dialog", { hasText: "Where this came from" });
  await again.getByRole("button", { name: "Unpin" }).click();
  await expect(win.locator(".fs-chip.fs-pinned")).toHaveCount(1);
  expect(await page.evaluate(() => FieldSources.list(caseData).map(p => p.field))).toEqual([dateKey]);
});
