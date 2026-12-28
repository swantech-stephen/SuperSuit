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
  // a name no window has is refused, with the ones that can be pinned (a pin nobody could see is no use)
  const madeUp = (await call("agent", { field: "Damages: Straw house", document: "Exhibit 1", page: 1 })).result.error;
  expect(madeUp).toMatch(/No box or row in the open window is called "Damages: Straw house"/);
  expect(madeUp).toContain(key);
  expect((await call("ask", {})).result.canPinNow).toContain(key);
  expect(await page.evaluate(() => Object.keys(caseData.fieldSources).length)).toBe(2);
  // unpin from the chip
  await win.getByLabel("Fare paid").locator("xpath=following-sibling::button[1]").click();
  const again = page.locator("dialog.app-dialog", { hasText: "Where this came from" });
  await again.getByRole("button", { name: "Unpin" }).click();
  await expect(win.locator(".fs-chip.fs-pinned")).toHaveCount(1);
  expect(await page.evaluate(() => FieldSources.list(caseData).map(p => p.field))).toEqual([dateKey]);
});

// #1477: a letter drafted from a window with pins keeps them, and can list them as its enclosures
test("a draft made from a window carries its pinned pages and can list them as enclosures", async ({ page }) => {
  await openApp(page);
  await page.evaluate(async () => {
    startEmptyCase(); normalizeCaseData(); renderAll(); setPack("disputes", true);
    await handleFiles([new File(["E-ticket receipt\nFare paid: $412.00"], "receipt.txt", { type: "text/plain" })], "exhibits");
    saveCaseState(); openAirlineRefund();
  });
  const win = page.locator("dialog.app-dialog", { hasText: "Fare paid" }).first();
  await win.getByLabel("Airline", { exact: true }).fill("Coastal Air");
  await win.getByLabel("Fare paid").fill("412.00");
  await win.getByLabel("Flight number").focus();
  await page.evaluate(() => { const t = document.querySelector("dialog.app-dialog[open] .app-dialog-title").textContent; FieldSources.set(caseData, FieldSources.key(t, "Fare paid"), { ref: "Exhibit 1", page: 1, value: "412.00" }, DocBrowser.list(caseData)); });
  await win.getByRole("button", { name: "Draft: ask for the refund" }).click();
  const strip = page.locator("#pleadingModal #draftSources");
  await expect(strip).toBeVisible();
  await expect(strip.locator(".draft-source")).toHaveText(["Fare paid (412.00): Exhibit 1, Pg 1"]);
  expect(await page.evaluate(() => caseData.drafts[0].sources)).toEqual([{ label: "Fare paid", source: "Exhibit 1, Pg 1", value: "412.00" }]);
  await strip.getByRole("button", { name: "List them as enclosures" }).click();
  await expect(page.locator("#pleadingPaper [data-enclosures]")).toContainText("Exhibit 1, Pg 1: Fare paid (412.00)");
  // once only, and it is saved with the draft
  await strip.getByRole("button", { name: "List them as enclosures" }).click();
  await expect(page.locator("#pleadingPaper [data-enclosures]")).toHaveCount(1);
  expect(await page.evaluate(() => caseData.drafts[0].html)).toContain("Enclosures");
  // a draft made with no window open has no pins, and shows no strip
  await page.evaluate(() => { closeDraftEditor(); document.querySelectorAll("dialog.app-dialog[open]").forEach(d => d.close()); createDraft("letter", "Plain letter", "<p>Hello</p>"); });
  await expect(strip).toBeHidden();
});

// #1477: a row of a list has no box of its own; its amount is pinned by the row's id
test("pin a row's amount, draft the window's letter, and the pinned page is listed with the draft", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await openApp(page);
  await page.evaluate(async () => {
    startEmptyCase(); normalizeCaseData(); renderAll(); setPack("disputes", true);
    await handleFiles([new File(["Store receipt\nLaptop $1,200.00"], "laptop.txt", { type: "text/plain" })], "exhibits");
    AirlineRefund.set(caseData, { what: "bag-lost", airline: "Coastal Air" });
    AirlineRefund.addBagItem(caseData, { label: "Laptop", value: 1200, kind: "contents", receipt: true });
    AirlineRefund.addBagItem(caseData, { label: "Suit", value: 300, kind: "contents", receipt: false });
    saveCaseState(); openAirlineRefund();
  });
  const win = page.locator("dialog.app-dialog", { hasText: "Bag claim" }).first();
  const rows = win.locator(".fly-items tbody tr");
  await expect(rows).toHaveCount(2);
  // every row offers a pin, without being in a box
  await expect(rows.locator(".fs-chip.fs-row")).toHaveCount(2);
  await rows.nth(0).locator(".fs-chip").click();
  const pick = page.locator("dialog.app-dialog", { hasText: "Where this came from" });
  await expect(pick).toContainText("Bag item: Laptop");
  await expect(pick).toContainText("($12.00)");
  await pick.getByRole("button", { name: "Pin this page" }).click();
  await expect(rows.nth(0).locator(".fs-chip.fs-pinned")).toHaveAttribute("data-words", "Exhibit 1, Pg 1");
  await expect(page.getByText("Bag item: Laptop is pinned to Exhibit 1, Pg 1")).toBeVisible();
  const id = await page.evaluate(() => AirlineRefund.read(caseData).bagItems[0].id);
  expect(await page.evaluate(() => Object.keys(caseData.fieldSources))).toEqual([expect.stringMatching(new RegExp(`: Bag item #${id}$`))]);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  // the assistant pins the other row by the name a person would say, and gets the row's value and name with it
  const pinned = await page.evaluate(async () => {
    const run = ChatAgent.createRun("agent", { ...agentLimits() });
    return (await AgentTools.call("pin_source", { field: "bag item: suit", document: "Exhibit 1", page: 1 }, { run, caseData, subagent: null, inPool: false, claimEdit: () => ChatAgent.claimEdit(run), fail: error => ({ result: { error } }) })).result;
  });
  expect(pinned.source).toBe("Exhibit 1, Pg 1");
  await expect(rows.nth(1).locator(".fs-chip.fs-pinned")).toHaveAttribute("data-words", "Exhibit 1, Pg 1");
  expect(await page.evaluate(k => caseData.fieldSources[k], pinned.field)).toMatchObject({ name: "Suit", value: "$3.00" });
  await page.evaluate(k => { FieldSources.remove(caseData, k); drawFieldSourceChips(); document.querySelectorAll(".fs-chip.fs-row.fs-pinned").forEach((c, i) => { if (i) c.remove(); }); drawRowSourceChips(); }, pinned.field);
  // the window redraws; the pin stays on its row
  await win.getByLabel("Checked bag fee paid").fill("35");
  await win.getByLabel("File reference (from the bag report)").focus();
  await expect(rows.nth(0).locator(".fs-chip.fs-pinned")).toHaveAttribute("data-words", "Exhibit 1, Pg 1");
  await expect(rows.nth(1).locator(".fs-chip.fs-pinned")).toHaveCount(0);
  // the bag claim drafted from the window lists the row's page
  await win.getByRole("button", { name: "Draft: bag claim" }).click();
  const strip = page.locator("#pleadingModal #draftSources");
  await expect(strip.locator(".draft-source")).toHaveText(["Bag item: Laptop ($12.00): Exhibit 1, Pg 1"]);
  await page.evaluate(() => { closeDraftEditor(); });
  // removing the other row leaves the pin; removing the pinned row takes its pin with it
  await rows.nth(1).getByRole("button", { name: "Remove Suit" }).click();
  await expect(rows).toHaveCount(1);
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => Object.keys(caseData.fieldSources).length)).toBe(1);
  await rows.nth(0).getByRole("button", { name: "Remove Laptop" }).click();
  await expect.poll(() => page.evaluate(() => Object.keys(caseData.fieldSources).length)).toBe(0);
});

// The same chip in the other lists that opted in: a bounced payment after an account freeze
test("a bounced payment's row can be pinned to the page that shows it", async ({ page }) => {
  await openApp(page);
  await page.evaluate(async () => {
    startEmptyCase(); normalizeCaseData(); renderAll(); setPack("disputes", true);
    await handleFiles([new File(["Statement\nReturned item: Rent $900.00, fee $35.00"], "statement.txt", { type: "text/plain" })], "exhibits");
    saveCaseState(); openBankFreeze();
  });
  const win = page.locator("dialog.app-dialog[open]", { hasText: "Bank froze or closed my account" });
  await win.locator('[data-new="payee"]').fill("Landlord");
  await win.locator('[data-new="date"]').fill("2026-03-02");
  await win.locator('[data-new="amount"]').fill("900");
  await win.locator('[data-new="fee"]').fill("35");
  await win.getByRole("button", { name: "Add bounced payment" }).click();
  const row = win.locator(".bfz-list li").first();
  await row.locator(".fs-chip.fs-row").click();
  const pick = page.locator("dialog.app-dialog", { hasText: "Where this came from" });
  await expect(pick).toContainText("Bounced payment: Landlord");
  await pick.getByRole("button", { name: "Pin this page" }).click();
  await expect(row.locator(".fs-chip.fs-pinned")).toHaveAttribute("data-words", "Exhibit 1, Pg 1");
  expect(await page.evaluate(() => FieldSources.list(caseData)[0])).toMatchObject({ name: "Landlord", source: "Exhibit 1, Pg 1", value: "$900.00" });
});
