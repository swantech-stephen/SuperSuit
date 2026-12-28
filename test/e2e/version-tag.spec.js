// The version tag (#1484): the header shows what is running, says when the page is older than the code on the
// computer, and the page reloads itself when an update asks every page to. The update itself (pull, restart, the
// sign-in kept) is tested against a real server in test/app-update.test.js.
const { test, expect, openApp } = require("./helpers");

test("the tag shows the version, its window says where things stand, and the assistant can read it", async ({ page }) => {
  await openApp(page);
  const tag = page.locator("#versionTag");
  await expect(tag).toHaveText(/^v\d+\.\d+\.\d+/);
  await expect(tag).toHaveAttribute("data-state", "current");
  await tag.click();
  const win = page.locator("dialog.app-dialog", { hasText: "SuperSuit version" });
  await expect(win).toContainText("Up to date with the code on this computer.");
  await expect(win.getByRole("button", { name: "Reload this page" })).toBeVisible();
  await win.getByRole("button", { name: "Close" }).click();

  const view = await page.evaluate(async () => (await AgentTools.get("app_version").run({}, { fail: error => ({ error }) })).result);
  expect(view.state).toBe("current");
  expect(view.version).toMatch(/^\d+\.\d+\.\d+$/);
});

test("newer page files on disk turn the tag to Reload; an update reloads the page by itself", async ({ page }) => {
  await openApp(page);
  await expect(page.locator("#versionTag")).toHaveAttribute("data-state", "current");
  const real = await page.evaluate(() => versionState.info);

  // a page file changed on the computer (an AI app edited it, or a pull that needed no restart)
  let answer = { ...real, assetsAt: real.assetsAt + 5000 };
  await page.route("**/api/version", route => route.fulfill({ json: answer }));
  await page.evaluate(() => checkVersionTag());
  await expect(page.locator("#versionTag")).toHaveText(/· Reload$/);
  await page.locator("#versionTag").click();
  await expect(page.locator("dialog.app-dialog", { hasText: "SuperSuit version" })).toContainText("This page is older than the code on this computer.");

  // an update asked every page to reload: with a window open, the page waits and says so
  answer = { ...real, reloadAt: real.reloadAt + 1000 };
  await page.evaluate(() => { window.__same = true; return checkVersionTag(); });
  await expect(page.locator(".toast, [role=status]").filter({ hasText: "SuperSuit was updated." }).first()).toBeVisible();
  expect(await page.evaluate(() => window.__same)).toBe(true);
  await page.locator("dialog.app-dialog", { hasText: "SuperSuit version" }).getByRole("button", { name: "Close" }).click();

  // with nothing open, it saves and reloads
  await page.unroute("**/api/version");
  await page.route("**/api/version", route => route.fulfill({ json: { ...real, reloadAt: real.reloadAt + 2000 } }), { times: 1 });
  await Promise.all([page.waitForEvent("load"), page.evaluate(() => { document.activeElement && document.activeElement.blur(); checkVersionTag(); })]);
  await page.waitForFunction(() => window.caseStateLoaded === true);
  expect(await page.evaluate(() => window.__same)).toBeUndefined();
  await expect(page.locator("#versionTag")).toHaveAttribute("data-state", "current");
});

test("after an update the tag's window offers Go back a version, and asks first (#1489)", async ({ page }) => {
  await openApp(page);
  await expect(page.locator("#versionTag")).toHaveAttribute("data-state", "current");
  const real = await page.evaluate(() => versionState.info);
  const sent = [];
  await page.route("**/api/version", route => route.fulfill({ json: { ...real, git: true, mayUpdate: true, canGoBack: true, before: { commit: "abc1234", at: 1 } } }));
  await page.route("**/api/version/update", route => { sent.push(route.request().postDataJSON()); route.fulfill({ json: { ...real, back: { from: real.commit, to: "abc1234" }, reload: false, summary: "Went back to the version before the update (abc1234). Update now returns to the newest." } }); });
  await page.locator("#versionTag").click();
  await page.locator("dialog.app-dialog", { hasText: "SuperSuit version" }).getByRole("button", { name: "Go back a version" }).click();
  const sure = page.locator("dialog.app-dialog", { hasText: "Your matters aren't touched" });
  await expect(sure).toContainText("abc1234");
  await sure.getByRole("button", { name: "Go back", exact: true }).click();
  await expect(page.locator(".toast, [role=status]").filter({ hasText: "Went back to the version before the update" }).first()).toBeVisible();
  expect(sent).toEqual([{ back: true }]);

  // on the earlier version, the window says so and Update now returns
  await page.unroute("**/api/version");
  await page.route("**/api/version", route => route.fulfill({ json: { ...real, git: true, mayUpdate: true, heldBack: true, canGoBack: false, branch: "supersuit-before-update" } }));
  await page.locator("#versionTag").click();
  const win = page.locator("dialog.app-dialog", { hasText: "SuperSuit version" });
  await expect(win).toContainText("This is the version from before the last update.");
  await win.getByRole("button", { name: "Update now" }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toEqual({ pull: true });
});

test("after an update the page says what changed; a plain reload says nothing (#1487)", async ({ page }) => {
  await openApp(page);
  await expect(page.locator("#versionTag")).toHaveAttribute("data-state", "current");
  await page.waitForFunction(() => !!localStorage.getItem("supersuit:whats-new"));
  await expect(page.locator("#updatedLine")).toHaveCount(0);            // the first time: nothing is "new"

  await page.reload();
  await page.waitForFunction(() => window.caseStateLoaded === true && versionState.changelog);
  await expect(page.locator("#updatedLine")).toHaveCount(0);            // the same code

  // as if the page was last open on an earlier commit that had all but the two newest entries
  const titles = await page.evaluate(() => {
    const kept = JSON.parse(localStorage.getItem("supersuit:whats-new"));
    localStorage.setItem("supersuit:whats-new", JSON.stringify({ ...kept, commit: "0000000", seen: kept.seen.slice(2) }));
    return versionState.changelog.slice(0, 2).map(e => e.title);
  });
  await page.reload();
  const line = page.locator("#updatedLine");
  await expect(line).toContainText(/Updated to v\d+\.\d+\.\d+/);
  await line.getByRole("button", { name: "What changed (2)" }).click();
  const win = page.locator("dialog.app-dialog", { hasText: "What changed" });
  await expect(win).toContainText("New since this page was last open:");
  for (const t of titles) await expect(win).toContainText(t);
  await expect(win.locator("li")).toHaveCount(2);
  await win.getByRole("button", { name: "Close" }).click();

  // from the tag, any time
  await page.reload();
  await page.waitForFunction(() => window.caseStateLoaded === true && versionState.changelog);
  await expect(page.locator("#updatedLine")).toHaveCount(0);
  await page.locator("#versionTag").click();
  await page.locator("dialog.app-dialog", { hasText: "SuperSuit version" }).getByRole("button", { name: "What changed" }).click();
  await expect(page.locator("dialog.app-dialog", { hasText: "The newest changes:" }).locator("li")).toHaveCount(8);
});
