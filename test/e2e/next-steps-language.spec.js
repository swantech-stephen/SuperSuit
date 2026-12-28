// Next steps in another language: a step's sentence has its legal terms marked up (several text nodes), so it is
// translated as one piece (data-lang-whole), and switching back restores the English with its terms. Also: a
// response date that has gone by reads as passed.
const { test, expect, openApp } = require("./helpers");

test("a passed response date reads as passed, and the steps read in Spanish and back", async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    caseData.partyRole = "PLAINTIFF";
    caseData.caseInfo = { ...(caseData.caseInfo || {}), plaintiff: "Avery Stone", defendant: "Harbor Storage LLC", caseNumber: "24-CV-100" };
    caseData.interrogatories = [{ text: "State your name.", servedBy: "DEFENDANT", servedOn: "2026-04-10", dueOn: "2026-05-11" }];
    normalizeCaseData(); saveCaseState(); renderAll();
  });
  const panel = page.locator("#nextStepsSection");
  const step = panel.locator('[data-step="respond-interrogatories"]');
  await expect(step.locator("strong")).toHaveText("Answer their 1 interrogatory: due May 11, 2026, now passed");
  await expect(step).toContainText("That date has passed. Ask for more time drafts a request to extend it");
  await expect(panel.locator(".next-steps-stage abbr.legal-term").first()).toBeVisible();
  if (process.env.SHOT) { await panel.scrollIntoViewIfNeeded(); await panel.screenshot({ path: process.env.SHOT }); }

  await page.evaluate(() => { setLanguage("es"); });
  await expect(step.locator("strong")).toHaveText("Respuesta a sus 1 interrogatorio: venció el 11 de mayo de 2026");
  await expect(step).toContainText("Esa fecha ya pasó");
  await expect(panel.locator(".next-steps-stage")).toContainText("Las dos partes intercambian información");
  await expect(panel.locator(".next-steps-stage")).not.toContainText("Both sides");
  // drawn again while in Spanish: still Spanish
  await page.evaluate(() => renderNextSteps());
  await expect(step.locator("strong")).toHaveText("Respuesta a sus 1 interrogatorio: venció el 11 de mayo de 2026");

  await page.evaluate(() => { setLanguage("en"); });
  await expect(step.locator("strong")).toHaveText("Answer their 1 interrogatory: due May 11, 2026, now passed");
  await expect(panel.locator(".next-steps-stage")).toContainText("Both sides exchange information");
  await expect(panel.locator(".next-steps-stage abbr.legal-term").first()).toBeVisible();
});
