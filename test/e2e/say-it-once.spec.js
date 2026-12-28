// Say it once (#1513): the employer typed in one window is offered in the next window that asks for it. Nothing is
// filled in without the press, and dates, amounts and settings are never remembered.
const { test, expect, openApp } = require("./helpers");

test("what was typed in one window is offered in another, and one press fills it", async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => { startEmptyCase(); normalizeCaseData(); saveCaseState(); renderAll(); openWageClaim(); });
  const wages = page.locator("dialog.app-dialog", { hasText: "Unpaid wages and overtime" });
  await expect(wages).toBeVisible();
  // nothing to offer yet
  await expect(wages.locator(".bx-tray")).toHaveCount(0);
  await wages.getByLabel("Employer", { exact: true }).fill("Harbor Freight Lines LLC");
  await wages.getByLabel("Employer", { exact: true }).dispatchEvent("change");
  expect(await page.evaluate(() => caseData.boxMemory.employer)).toMatchObject({ label: "Employer", value: "Harbor Freight Lines LLC", window: "Unpaid wages and overtime" });
  // a date, an amount and a list in the same window are not remembered
  const kinds = await page.evaluate(() => {
    const d = topAppWindow();
    d.querySelectorAll('input[type="date"], input[inputmode="decimal"], select').forEach(el => {
      if (el.type === "date") el.value = "2026-03-02"; else if (el.tagName === "SELECT") el.selectedIndex = Math.min(1, el.options.length - 1); else el.value = "1250.00";
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
    return Object.keys(caseData.boxMemory);
  });
  expect(kinds).toEqual(["employer"]);
  // the same window doesn't offer its own value back
  await expect(wages.locator(".bx-tray")).toHaveCount(0);
  await wages.getByRole("button", { name: "Close" }).click();

  await page.evaluate(() => { openSeverance(); });
  const sev = page.locator("dialog.app-dialog", { hasText: "Severance agreement" });
  const row = sev.locator(".bx-sug");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Employer: Harbor Freight Lines LLC as in Unpaid wages and overtime");
  await expect(sev.getByLabel("Employer", { exact: true })).toHaveValue("");
  expect(await page.evaluate(() => (caseData.severance || {}).employer || "")).toBe("");
  // an assistant looking at the window is told what was typed before
  const seen = await page.evaluate(() => AgentTools.get("look_at_screen").run({}, {}));
  expect(seen.result.boxes.find(b => b.label === "Employer").typedBefore).toBe("Harbor Freight Lines LLC (as in Unpaid wages and overtime)");
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await sev.getByRole("button", { name: "Use Harbor Freight Lines LLC for Employer" }).click();
  await expect(sev.getByLabel("Employer", { exact: true })).toHaveValue("Harbor Freight Lines LLC");
  await expect(sev.locator(".bx-tray")).toHaveCount(0);
  await sev.getByRole("button", { name: "Close" }).click();

  // dismissed in a window: not offered there again while it is open, though the window draws itself again
  await page.evaluate(() => { openMedicalLeave(); });
  const leave = page.locator("dialog.app-dialog", { hasText: "Medical leave or pregnancy accommodation" });
  await expect(leave.locator(".bx-sug")).toHaveCount(1);
  await leave.getByRole("button", { name: "Dismiss the suggestion for Employer" }).click();
  await page.evaluate(() => { const c = topAppWindow().querySelector(".app-dialog-content"); c.appendChild(document.createElement("span")); });
  await page.waitForTimeout(400);
  await expect(leave.locator(".bx-tray")).toHaveCount(0);
  await leave.getByRole("button", { name: "Close" }).click();

  // what is typed in a settings window isn't the matter's
  const before = await page.evaluate(() => JSON.stringify(caseData.boxMemory));
  await page.evaluate(() => {
    const d = document.createElement("div");
    d.innerHTML = '<label>Employer <input class="field-input" value=""></label><label>Password <input type="password"></label>';
    openDialog({ title: "Account settings", content: d, actions: [{ label: "Close", value: "close" }] });
  });
  const acct = page.locator("dialog.app-dialog", { hasText: "Account settings" });
  await expect(acct).toBeVisible();
  await page.waitForTimeout(400);
  await expect(acct.locator(".bx-tray")).toHaveCount(0);
  await acct.getByLabel("Employer").fill("Someone Else Inc");
  await acct.getByLabel("Employer").dispatchEvent("change");
  expect(await page.evaluate(() => JSON.stringify(caseData.boxMemory))).toBe(before);
});

test("what is remembered can be seen, forgotten and turned off", async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    startEmptyCase(); normalizeCaseData();
    BoxMemory.remember(caseData, { label: "Employer", value: "Harbor Freight Lines LLC", kind: "text" }, "Unpaid wages and overtime");
    BoxMemory.remember(caseData, { label: "Claim number", value: "WC-2026-004417", kind: "text" }, "Workers' compensation");
    saveCaseState(); renderAll(); openSeverance();
  });
  const sev = page.locator("dialog.app-dialog", { hasText: "Severance agreement" });
  await expect(sev.locator(".bx-sug")).toHaveCount(1);
  await sev.getByRole("button", { name: "What's remembered" }).click();
  const list = page.locator("dialog.app-dialog", { hasText: "Say it once: what is remembered" });
  await expect(list.locator(".sio-table tbody tr")).toHaveCount(2);
  await expect(list.locator(".sio-table tbody")).toContainText("WC-2026-004417");
  if (process.env.SHOT) await list.screenshot({ path: process.env.SHOT });
  await list.getByRole("button", { name: "Forget Claim number" }).click();
  await expect(list.locator(".sio-table tbody tr")).toHaveCount(1);
  expect(await page.evaluate(() => Object.keys(caseData.boxMemory))).toEqual(["employer"]);
  // off: the offer waiting in the window behind goes, and nothing new is kept
  await list.getByLabel("Offer what I typed before").uncheck();
  await expect(sev.locator(".bx-tray")).toHaveCount(0);
  expect(await page.evaluate(() => [caseData.sayItOnceOff, BoxMemory.remember(caseData, { label: "Landlord", value: "Harbor Homes LLC", kind: "text" }, "Security deposit")])).toEqual([true, ""]);
  await list.getByLabel("Offer what I typed before").check();
  await list.getByRole("button", { name: "Forget all 1" }).click();
  await expect(list).toContainText("Nothing is remembered yet.");
  expect(await page.evaluate(() => "boxMemory" in caseData)).toBe(false);
});
