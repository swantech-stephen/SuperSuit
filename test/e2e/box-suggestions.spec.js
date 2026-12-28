// Suggestions for a window's boxes (#1509): an assistant suggests, the person presses Use. Nothing is typed and
// nothing in the matter changes until then; Use fills the box as typing does and pins the page it came from.
const { test, expect, openApp } = require("./helpers");

test("suggested values wait under their boxes; Use fills the box and pins its page; what can't be offered says why", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await openApp(page);
  await page.evaluate(async () => {
    startEmptyCase(); normalizeCaseData(); renderAll(); setPack("disputes", true);
    await handleFiles([new File(["E-ticket receipt\nMeadow Air flight MA 204\nFare paid: $412.00"], "receipt.txt", { type: "text/plain" })], "exhibits");
    saveCaseState();
  });
  const call = args => page.evaluate(async a => {
    const run = ChatAgent.createRun("chat");   // Ask mode: the tool changes nothing by itself
    return (await AgentTools.call("suggest_for_boxes", a, { run, caseData, subagent: null, inPool: false, claimEdit: () => ChatAgent.claimEdit(run), fail: error => ({ result: { error } }) })).result;
  }, args);
  expect((await call({ suggestions: [{ box: "Fare paid", value: "412.00" }] })).error).toMatch(/No window is open/);

  await page.evaluate(() => { openAirlineRefund(); });
  const win = page.locator("dialog.app-dialog", { hasText: "Fare paid" }).first();
  await expect(win).toBeVisible();
  const before = await page.evaluate(() => JSON.stringify({ ...caseData, caseHash: "" }));
  const out = await call({ suggestions: [
    { box: "Fare paid", value: "$412.00", from: "Exhibit 1, Pg 1" },
    { box: "Airline", value: "Meadow Air", from: "Exhibit 1, Pg 1" },
    { box: "Flight number", value: "MA 204", from: "Exhibit 9, Pg 4" },
    { box: "Flight date", value: "February 30, 2026" },   // (2026-02-30 is refused before any tool runs)
    { box: "Paid with", value: "Bitcoin" },
    { box: "Seat", value: "12A" }
  ] });
  expect(out.window).toMatch(/Airline/);
  expect(out.offered).toEqual([
    { box: "Fare paid", value: "412.00", from: "Exhibit 1, Pg 1" },
    { box: "Airline", value: "Meadow Air", from: "Exhibit 1, Pg 1" },
    { box: "Flight number", value: "MA 204" }
  ]);
  expect(out.skipped.map(s => s.box)).toEqual(["Flight date", "Paid with", "Seat", "Flight number"]);
  expect(out.skipped[3].why).toMatch(/isn't a page in this matter/);
  await expect(win.locator(".bx-sug")).toHaveCount(3);
  // offered, not typed: the boxes are still empty and the matter is as it was
  await expect(win.getByLabel("Fare paid", { exact: true })).toHaveValue("");
  expect(await page.evaluate(() => JSON.stringify({ ...caseData, caseHash: "" }))).toBe(before);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });

  // Use: the box is filled, the window keeps it as if typed, and the page is pinned as its source
  const fareSug = win.locator('.bx-sug[data-bx-box="Fare paid"]');
  await expect(fareSug).toContainText("412.00");
  await fareSug.hover();
  await expect(win.getByLabel("Fare paid", { exact: true })).toHaveClass(/bx-target/);
  await fareSug.getByRole("button", { name: "Use 412.00 for Fare paid" }).click();
  await expect(win.getByLabel("Fare paid", { exact: true })).toHaveValue("412.00");
  await expect(win.locator(".bx-sug")).toHaveCount(2);
  await expect(win.locator(".fs-chip.fs-pinned")).toHaveAttribute("data-words", "Exhibit 1, Pg 1");
  expect(await page.evaluate(() => JSON.stringify(caseData.airlineRefund || caseData).includes("412"))).toBe(true);
  expect(await page.evaluate(() => Object.values(caseData.fieldSources || {}).map(p => `${p.ref} ${p.page} ${p.value}`))).toEqual(["Exhibit 1 1 412.00"]);

  // the page it came from opens from the suggestion; Dismiss takes one away without filling anything
  await win.locator('.bx-sug[data-bx-box="Airline"] .bx-sug-from').click();
  await expect(page.locator("dialog.page-viewer")).toBeVisible();
  await page.keyboard.press("Escape");
  await win.locator('.bx-sug[data-bx-box="Flight number"]').getByRole("button", { name: "Dismiss the suggestion for Flight number" }).click();
  await expect(win.getByLabel("Flight number", { exact: true })).toHaveValue("");
  await expect(win.locator(".bx-sug")).toHaveCount(1);

  // the assistant sees what is waiting, is told a box already says so, and can take the rest away
  const seen = await page.evaluate(async () => (await AgentTools.call("look_at_screen", {}, { run: ChatAgent.createRun("chat"), caseData, subagent: null, inPool: false, claimEdit: () => "no", fail: error => ({ result: { error } }) })).result);
  expect(seen.suggestionsWaiting).toBe(1);
  expect((await call({ suggestions: [{ box: "Fare paid", value: "412.00" }] })).skipped[0].why).toMatch(/already says that/);
  expect((await call({ clear: true })).cleared).toBe(1);
  await expect(win.locator(".bx-tray")).toHaveCount(0);
  // the tray's own Dismiss all, and a window that draws itself again keeps what is waiting
  await call({ suggestions: [{ box: "Airline", value: "Meadow Air" }] });
  await win.getByLabel("Confirmation code").fill("QX7RLM");
  await expect(win.locator(".bx-sug")).toHaveCount(1);
  await win.getByRole("button", { name: "Dismiss all" }).click();
  await expect(win.locator(".bx-tray")).toHaveCount(0);

  // a window with two boxes of one name ("To" a person, "To" the end of a range): the second goes by "To (2)"
  await page.evaluate(() => { document.querySelectorAll("dialog.app-dialog[open]").forEach(d => d.close()); openPreservationLetters(); });
  const letters = page.locator("dialog.app-dialog", { hasText: "Preservation letters" }).first();
  await expect(letters).toBeVisible();
  const both = await call({ suggestions: [{ box: "To", value: "Harbor Storage LLC" }, { box: "To (2)", value: "March 9, 2026" }] });
  expect(both.offered).toEqual([{ box: "To", value: "Harbor Storage LLC" }, { box: "To (2)", value: "2026-03-09" }]);
  // a date reads as a date in the suggestion; the box gets the date itself
  await expect(letters.locator(".bx-sug", { hasText: "To (2)" }).locator("strong")).toHaveText("Mar 9, 2026");
  await letters.getByRole("button", { name: "Use 2026-03-09 for To (2)" }).click();
  await letters.getByRole("button", { name: "Use Harbor Storage LLC for To" }).click();
  expect(await page.evaluate(() => ShowScreen.boxes(screenBoxes()).boxes.filter(b => /^To/.test(b.label)).map(b => `${b.label}=${b.value}`))).toEqual(["To=Harbor Storage LLC", "To (2)=2026-03-09"]);
});

// In a records matter the page a suggestion came from is called what the Documents panel calls it
test("a records matter's suggestions say Document, not Exhibit", async ({ page }) => {
  await openApp(page);
  await page.evaluate(async () => {
    loadSampleMatter("farm");
    await new Promise(r => setTimeout(r, 300));
    openFarmLeases();
  });
  const win = page.locator("dialog.app-dialog", { hasText: "Farmland leases" });
  await expect(win).toBeVisible();
  const out = await page.evaluate(async () => {
    const run = ChatAgent.createRun("chat");
    return (await AgentTools.call("suggest_for_boxes", { suggestions: [{ box: "Rent amount", value: "900.00", from: "Exhibit 3, Pg 1" }] }, { run, caseData, subagent: null, inPool: false, claimEdit: () => ChatAgent.claimEdit(run), fail: error => ({ result: { error } }) })).result;
  });
  expect(out.offered).toEqual([{ box: "Rent amount", value: "900.00", from: "Exhibit 3, Pg 1" }]);   // the assistant's own name for it stays
  await expect(win.locator(".bx-sug-from")).toHaveText("Document 3, Pg 1");
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
});
