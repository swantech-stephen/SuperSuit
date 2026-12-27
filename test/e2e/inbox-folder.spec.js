// The inbox folder (#1481): a folder on this computer whose new files are offered under the drop zone, added with
// the same upload as a dropped file, and moved into its Added folder
const fs = require("fs");
const os = require("os");
const path = require("path");
const { test, expect, openApp } = require("./helpers");

const put = (dir, name, text, ageMs = 60_000) => {
  fs.writeFileSync(path.join(dir, name), text);
  const t = new Date(Date.now() - ageMs);
  fs.utimesSync(path.join(dir, name), t, t);
};

test("turn it on, a file in the folder is offered, Add them adds it and moves it to Added", async ({ page }) => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "inbox-e2e-")), "SuperSuit Inbox");
  await openApp(page);
  const box = page.locator("#inboxFolder");
  await expect(box.getByRole("button", { name: "Set up an inbox folder" })).toBeVisible();

  await box.getByRole("button", { name: "Set up an inbox folder" }).click();
  const win = page.locator("dialog.app-dialog", { hasText: "Inbox folder" });
  await expect(win.getByLabel("Folder")).not.toHaveValue("");            // a folder is suggested
  await win.getByLabel("Folder").fill(dir);
  await win.getByRole("button", { name: "Turn it on" }).click();
  await expect(box).toContainText("Inbox folder: nothing new.");
  expect(fs.statSync(dir).isDirectory()).toBe(true);

  put(dir, "receipt.txt", "E-ticket receipt\nFare paid: $412.00");
  put(dir, "installer.exe", "x");
  put(dir, "still-scanning.txt", "half a page", 0);
  await box.getByRole("button", { name: "Look again" }).click();
  await expect(box).toContainText("1 new file in your inbox folder");
  await expect(box).toContainText("receipt.txt");
  await expect(box).toContainText("still-scanning.txt (still being written)");
  await expect(box).toContainText("1 left in the folder");

  await box.getByRole("button", { name: "Add them" }).click();
  await expect(page.locator("#documentList .exhibit-card")).toHaveCount(1);
  await expect(page.locator("#documentList")).toContainText("receipt.txt");
  await expect(box).not.toContainText("1 new file");
  expect(fs.existsSync(path.join(dir, "Added", "receipt.txt"))).toBe(true);
  expect(fs.existsSync(path.join(dir, "receipt.txt"))).toBe(false);
  expect(fs.existsSync(path.join(dir, "installer.exe"))).toBe(true);     // left where it was

  // the assistant: sees what is waiting in Ask mode and may not add; adds in Agent mode
  put(dir, "letter.txt", "Dear tenant, the deposit will be returned in 30 days.");
  const tool = (args, edits) => page.evaluate(async ({ args, edits }) => {
    const ctx = { caseData, claimEdit: () => edits ? null : "Ask mode doesn't change the case.", fail: error => ({ error }) };
    return AgentTools.get("check_inbox_folder").run(args, ctx);
  }, { args, edits });
  expect((await tool({}, false)).result.new).toEqual(["letter.txt"]);
  expect((await tool({ add: true }, false)).error).toContain("Ask mode");
  expect(await page.evaluate(() => CaseDocs.exhibits(caseData).length)).toBe(1);
  expect((await tool({ add: true }, true)).result.added).toEqual(["letter.txt"]);
  await expect(page.locator("#documentList .exhibit-card")).toHaveCount(2);

  // by themselves: ticked, a new file comes in on the next look with no press
  await box.getByRole("button", { name: "Folder settings" }).click();
  await win.getByLabel("Add new files by themselves, without asking").check();
  await win.getByRole("button", { name: "Save" }).click();
  put(dir, "notice.txt", "Notice of rent increase effective March 1.");
  await page.evaluate(() => checkInboxFolder());
  await expect(page.locator("#documentList .exhibit-card")).toHaveCount(3);
  expect(fs.existsSync(path.join(dir, "Added", "notice.txt"))).toBe(true);

  // off: the line goes back to the offer, and the folder is left alone
  await box.getByRole("button", { name: "Folder settings" }).click();
  await win.getByRole("button", { name: "Turn it off" }).click();
  await expect(box.getByRole("button", { name: "Set up an inbox folder" })).toBeVisible();
  expect(fs.existsSync(path.join(dir, "Added", "letter.txt"))).toBe(true);
});
