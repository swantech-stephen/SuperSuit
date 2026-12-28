// Time limits to file (#449): pick the kind of claim and the date it arose (typed or from the chronology), see the
// listed period with its statute, the last day and the warning; the count row and the Deadlines list show it too.
const { test, expect, openApp } = require("./helpers");

test("time limits to file: from the chronology to the last day, on the count and in Deadlines", async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    startEmptyCase();
    caseData.caseInfo.jurisdiction = "GA";
    const d = new Date(Date.now() - (2 * 365 - 40) * 86400000).toISOString().slice(0, 10);
    caseData.timeline = [{ date: d, event: "The ceiling collapsed on me at the store.", status: "Pending" }];
    caseData.counts = [{ id: "c1", title: "Negligence", description: "", answer: "", servedBy: "PLAINTIFF" }];
    normalizeCaseData(); saveCaseState(); renderAll();
    openLimitations();
  });
  const sec = page.locator(".lim .lim-count").first();
  await expect(sec.locator(".lim-type option").first()).toHaveText("Looks like: Personal injury (negligence)");
  await expect(sec).toContainText("Still needed: the date the claim arose");
  await expect(sec).toContainText("2 years (O.C.G.A. § 9-3-33)");
  await expect(sec).toContainText("entered from memory: check the statute");
  await sec.locator(".lim-fact").selectOption({ index: 1 });
  await expect(sec.locator(".lim-last")).toContainText(/Last day to file, as counted here: .* · \d+ days left · 90 days or less left/);
  await expect(sec).toHaveClass(/is-90/);
  await sec.locator("summary").click();
  await expect(sec.locator(".lim-flags li").first()).toContainText("When the harm was discovered");
  if (process.env.SHOT) await page.locator(".lim").screenshot({ path: process.env.SHOT });

  // A typed period replaces the listed one
  await sec.locator(".lim-years").fill("4");
  await sec.locator(".lim-years").dispatchEvent("change");
  await expect(sec.locator(".lim-count, .lim-result").first()).toContainText("The period you entered is 4 years");
  await page.locator("dialog").filter({ has: page.locator(".lim") }).getByRole("button", { name: "Close" }).click();

  await page.evaluate(() => setWorkspaceTab("claims"));
  await expect(page.locator("#countsList .lim-line")).toContainText("Time limit to file (listed):");
  const due = await page.evaluate(() => DeadlineRules.list(caseData).find(d => d.type === "limitations"));
  expect(due.title).toBe("Time limit to file: Negligence");
  expect(await page.evaluate(() => caseData.counts[0].limitations.years)).toBe(4);
});

// #939: chronology dates typed as "Apr 4, 2026" are offered as the date a claim arose, not dropped
test("time limits: typed chronology dates are offered", async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    startEmptyCase();
    caseData.timeline = [{ date: "Apr 4, 2026", event: "The wall fell", status: "Pending" }, { date: "sometime in spring", event: "Undated", status: "Pending" }];
    caseData.counts = [{ id: "c1", title: "Negligence", description: "", answer: "", servedBy: "PLAINTIFF" }];
    normalizeCaseData(); saveCaseState(); renderAll(); openLimitations();
  });
  const pick = page.locator(".lim-fact").first();
  await expect(pick.locator("option")).toHaveCount(2);
  await expect(pick.locator("option").nth(1)).toHaveText("2026-04-04: The wall fell");
});

// The dates a claim's own words give are offered when the date it arose is missing: a press uses one, nothing sets itself
test("time limits: a date in the claim's own words is one press away", async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    startEmptyCase();
    caseData.caseInfo.jurisdiction = "GA";
    caseData.counts = [{ id: "c1", title: "Damage to property (fence)", description: "On April 6, 2026, Defendant drove through the fence. He came back on April 9, 2026.", answer: "", servedBy: "PLAINTIFF" }];
    normalizeCaseData(); saveCaseState(); renderAll(); openLimitations();
  });
  const sec = page.locator(".lim .lim-count").first();
  await expect(sec.locator(".lim-use")).toHaveText(["Apr 6, 2026", "Apr 9, 2026"]);
  expect(await page.evaluate(() => caseData.counts[0].limitations)).toBeUndefined();
  const told = await page.evaluate(() => AgentTools.get("limitations_check").run({}, { claimEdit: () => "", fail: e => ({ result: { error: e } }) }));
  expect(told.result.counts[0].datesTheCountMentions).toEqual(["2026-04-06", "2026-04-09"]);
  if (process.env.SHOT) await page.locator(".lim").screenshot({ path: process.env.SHOT });
  await sec.locator(".lim-use").first().click();
  await expect(sec.locator(".lim-arose")).toHaveValue("2026-04-06");
  await expect(sec.locator(".lim-use")).toHaveCount(0);
  await expect(sec.locator(".lim-last")).toContainText("Last day to file, as counted here");
});
