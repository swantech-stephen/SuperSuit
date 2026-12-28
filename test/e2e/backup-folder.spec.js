// Backups on a schedule (#1488): turn the folder on, a full backup appears in it by itself when one is due, the
// number kept holds, and the file opens with Open a backup
const fs = require("fs");
const os = require("os");
const path = require("path");
const { test, expect, openApp, fixture } = require("./helpers");

test("a folder gets the matter's backup when one is due, keeps the newest, and the backup opens", async ({ page }) => {
  const folder = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "e2e-bk-")), "Backups");
  await openApp(page);
  await page.evaluate(() => { caseData.caseInfo.caseTitle = "Stone v. Harbor Storage"; saveCaseState(); });
  await page.setInputFiles("#fileInput", [fixture("notes.txt")]);
  await page.waitForFunction(() => CaseDocs.exhibits(caseData).length === 1);

  // File → Backups to a folder
  await page.evaluate(() => { openBackupFolderSettings(); });
  const win = page.locator("dialog.app-dialog", { hasText: "Backups to a folder" });
  await win.locator('[name="path"]').fill(folder);
  await win.locator('[name="keep"]').fill("2");
  await win.getByRole("button", { name: "Turn it on" }).click();
  // turning it on makes the first one, since none exists
  await expect.poll(() => fs.existsSync(folder) ? fs.readdirSync(folder).filter(n => n.endsWith(".opencase.zip")).length : 0).toBe(1);
  const [name] = fs.readdirSync(folder);
  expect(name).toMatch(/^Stone_v._Harbor_Storage-backup-\d{4}-\d{2}-\d{2}\.opencase\.zip$/);
  await expect(page.locator("#backupFolderDesc")).toHaveText(/Last backup of this matter: just now \(1 kept\)\./);

  // the save chip stops warning, and its window counts the folder as a second place (#1498)
  await expect(page.locator("#saveStatus")).toHaveText("Saved in this browser · backed up to a folder");
  await expect(page.locator("#saveStatus")).toHaveClass(/is-ok/);
  await page.locator("#saveStatus").click();
  const room = page.locator("dialog.app-dialog[open]", { hasText: "Where this case is saved" });
  await expect(room.locator('[data-br-place="folder"].is-ok')).toContainText("Last backup of this matter: just now.");
  await expect(room.locator(".br-sum")).toHaveText("This matter is kept in 2 places.");
  await expect(room.locator(".br-sum.is-only")).toHaveCount(0);
  if (process.env.SHOT) await room.screenshot({ path: process.env.SHOT });
  await room.getByRole("button", { name: "Close" }).click();

  // not due again today
  expect(await page.evaluate(() => checkBackupDue())).toBe(false);

  // two older ones are in the folder; the next backup leaves the newest two
  const old = d => { const p = path.join(folder, name.replace(/\d{4}-\d{2}-\d{2}/, d)); fs.copyFileSync(path.join(folder, name), p); const t = new Date(`${d}T12:00:00`); fs.utimesSync(p, t, t); };
  old("2020-01-01"); old("2020-01-02");
  const t = new Date("2020-01-03T12:00:00"); fs.utimesSync(path.join(folder, name), t, t);   // today's is now "old", so one is due
  expect(await page.evaluate(() => checkBackupDue())).toBe(true);
  expect(fs.readdirSync(folder).sort()).toEqual([name.replace(/\d{4}-\d{2}-\d{2}/, "2020-01-02"), name].sort());

  // the assistant can say where things stand
  const view = await page.evaluate(async () => (await AgentTools.get("case_backups").run({}, { fail: error => ({ error }) })).result);
  expect(view.on).toBe(true);
  expect(view.backups).toHaveLength(2);

  // and the file is a real backup: it opens
  await page.evaluate(() => startEmptyCase());
  await page.setInputFiles("#importJsonInput", path.join(folder, name));
  await page.locator(".app-dialog button", { hasText: "Restore" }).click();
  await page.waitForFunction(() => CaseDocs.exhibits(caseData).length === 1, null, { timeout: 20_000 });
  expect(await page.evaluate(() => caseData.caseInfo.caseTitle)).toBe("Stone v. Harbor Storage");
});
