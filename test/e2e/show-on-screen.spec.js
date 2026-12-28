const { test, expect, openApp } = require("./helpers");

// #1496: the assistant opens a page, a window or a tab for the person; it changes nothing and can't open what
// replaces the matter
test("show_on_screen opens a page, a window and a tab, in Ask mode too; demos and Start over are refused", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 820 });
  await openApp(page);
  await page.evaluate(async () => {
    startEmptyCase(); normalizeCaseData(); renderAll();
    await handleFiles([new File(["Lease\nRent is $900 a month."], "lease.txt", { type: "text/plain" })], "exhibits");
    await handleFiles([new File(["Receipt\nPaid $40."], "receipt.txt", { type: "text/plain" })], "exhibits");
    saveCaseState();
  });
  const call = args => page.evaluate(async args => {
    const run = ChatAgent.createRun("ask", { ...agentLimits() });
    return AgentTools.call("show_on_screen", args, { run, caseData, subagent: null, inPool: false, claimEdit: () => ChatAgent.claimEdit(run), fail: error => ({ result: { error } }) });
  }, args);
  // the fingerprint of the case is worked out a moment after a file is added, so it is left out of the comparison
  const before = await page.evaluate(() => JSON.stringify({ ...caseData, caseHash: "" }));

  // the list, and a search of it
  const all = (await call({})).result;
  expect(all.count).toBeGreaterThan(100);
  expect(all.tabs).toContain("Chronology");
  expect(JSON.stringify(all.groups)).not.toMatch(/Start over|Three Little Pigs|Undo|Load from cloud/);
  expect((await call({ find: "deadlines" })).result.groups["Dates and deadlines"]).toContain("Deadlines");

  // a window, by name
  expect((await call({ window: "Damages" })).result).toEqual({ showing: "Damages", under: "Money" });
  const dmg = page.locator("dialog.app-dialog[open]", { hasText: "Damages" });
  await expect(dmg).toBeVisible();
  await page.evaluate(() => document.querySelectorAll("dialog.app-dialog[open]").forEach(d => d.close()));

  // refused: what replaces the matter
  expect((await call({ window: "Start over with an empty case" })).result.error).toMatch(/for the person to open/);
  expect((await call({ window: "Three Little Pigs v. Wolfe" })).result.error).toMatch(/for the person to open/);
  expect((await call({ window: "Undo" })).result.error).toMatch(/for the person to open/);
  expect((await call({ window: "no such thing at all" })).result.error).toMatch(/No window here/);

  // a tab
  expect((await call({ tab: "Chronology" })).result).toEqual({ showing: "Chronology tab" });
  await expect.poll(() => page.evaluate(() => document.querySelector(".workspace-tab.active, [role=tab][aria-selected=true]")?.textContent.trim())).toMatch(/Chronology/);
  expect((await call({ tab: "Nowhere" })).result.error).toMatch(/The tabs are: Overview/);

  // a page
  expect((await call({ page: "Exhibit 9, Pg 1" })).result.error).toMatch(/No page here/);
  expect((await call({ page: "Exhibit 1, Pg 1" })).result).toEqual({ showing: "Exhibit 1, Pg 1" });
  await expect(page.locator("#pageViewer, .page-viewer").first()).toBeVisible();
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });

  // and the other way: what the person has open
  const look = () => page.evaluate(async () => (await AgentTools.call("look_at_screen", {}, { run: ChatAgent.createRun("ask", { ...agentLimits() }), caseData, subagent: null, inPool: false, claimEdit: () => "no", fail: error => ({ result: { error } }) })).result);
  expect(await look()).toMatchObject({ tab: "Chronology", page: "Exhibit 1, Pg 1", file: "lease.txt" });
  // a page the document doesn't have is refused, and a second page takes the open viewer's place
  expect((await call({ page: "Exhibit 1, Pg 7" })).result.error).toMatch(/has 1 page; "Exhibit 1, Pg 7" isn't one of them/);
  expect((await call({ page: "exhibit 2 page 1" })).result).toEqual({ showing: "Exhibit 2, Pg 1" });
  await expect(page.locator("dialog.page-viewer")).toHaveCount(1);
  expect(await look()).toMatchObject({ page: "Exhibit 2, Pg 1", file: "receipt.txt" });
  expect((await call({ tab: "timeline" })).result.showing).toBe("Chronology tab");
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog.page-viewer")).toHaveCount(0);
  await call({ window: "Damages" });
  await expect(page.locator("dialog.app-dialog[open]", { hasText: "Damages" })).toBeVisible();
  const seen = await look();
  expect(seen.page).toBeUndefined();
  expect(seen.windows.join(" ")).toMatch(/Damages/);
  await page.evaluate(() => document.querySelectorAll("dialog.app-dialog[open]").forEach(d => d.close()));
  expect((await look()).note).toMatch(/looking at the workspace/);
  await page.evaluate(() => { createDraft("letter", "Letter to the landlord", "<p>Hello</p>"); });
  await expect(page.locator("#pleadingModal")).toBeVisible();
  expect(await look()).toMatchObject({ draft: "Letter to the landlord" });
  await page.evaluate(() => { closeDraftEditor(); caseData.drafts = []; saveCaseState(); });

  // a next step whose button only opens something is pressed for the person; one that drafts is not
  const steps = await page.evaluate(() => ProSeGuide.nextSteps(caseData, { limit: 0 }).map(s => ({ title: s.title, action: s.action || null, opens: ShowScreen.opens(s.action) })));
  const opener = steps.findIndex(s => s.opens);
  if (opener >= 0) expect((await call({ step: opener + 1 })).result.showing).toBe(steps[opener].action.label);
  await page.evaluate(() => document.querySelectorAll("dialog.app-dialog[open]").forEach(d => d.close()));
  expect((await call({ step: 99 })).result.error).toMatch(/isn't one of them/);

  // nothing in the matter changed
  expect(await page.evaluate(() => JSON.stringify({ ...caseData, caseHash: "" }))).toBe(before);
});
