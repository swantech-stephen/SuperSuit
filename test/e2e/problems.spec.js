// The problems log (#1486): errors on the page show in the version tag's window with nothing from the case in
// them. The server's own notes (a 5xx answer, an uncaught error) and the linked app's tool: test/problems.test.js
const { test, expect, openApp } = require("./helpers");

test("page errors are listed from the version tag, without the case's words, and can be cleared", async ({ page, errors }) => {
  await openApp(page);
  await expect(page.locator("#versionTag")).toBeVisible();
  // the page: a script error and a promise nothing caught, both carrying words that could be a document's
  await page.evaluate(() => {
    setTimeout(() => { throw new Error(`renderLedger failed on "Dear Mr. Okafor, your deposit of $1,850 will not be returned"`); }, 0);
    Promise.reject(new Error("couldn't read the page"));
  });
  await expect.poll(async () => page.evaluate(async () => (await loadProblems()).filter(p => p.where === "page").length)).toBe(2);
  await expect(page.locator("#versionTag")).toHaveClass(/has-problems/);
  await page.locator("#versionTag").click();
  await page.locator("dialog.app-dialog", { hasText: "SuperSuit version" }).getByRole("button", { name: /^Problems \(\d+\)$/ }).click();
  const win = page.locator("dialog.app-dialog", { hasText: "Problems" }).last();
  await expect(win).toContainText(`renderLedger failed on "…"`);
  await expect(win).toContainText("couldn't read the page");
  await expect(win).not.toContainText("Okafor");
  await win.getByRole("button", { name: "Clear" }).click();
  await expect(page.locator("#versionTag")).not.toHaveClass(/has-problems/);
  expect(await page.evaluate(async () => (await loadProblems()).length)).toBe(0);
  // the errors this test caused on purpose are the only ones
  expect(errors.filter(e => !/renderLedger failed|couldn't read the page/.test(e))).toEqual([]);
  errors.length = 0;
});
