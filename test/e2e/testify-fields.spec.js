// What happened, written in any window, is a Testify note too (#1428): added once, changed when the box changes,
// and the window still keeps its own copy. Other boxes make no note.
const { test, expect, openApp } = require("./helpers");

test("a What happened box in a window becomes one Testify note, and writing in it again changes that note", async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => { startEmptyCase(); normalizeCaseData(); saveCaseState(); renderAll(); setPack("disputes", true); openDogBite(); });
  const dialog = page.locator("dialog.app-dialog", { hasText: "Bitten by a dog" });
  const box = dialog.getByLabel("What happened");
  await box.fill("The dog ran off its leash and bit my left calf.");
  await box.blur();
  await expect(page.getByText("Kept in Testify too (T1)")).toBeVisible();
  let notes = await page.evaluate(() => caseData.testify.map(n => ({ text: n.text, ref: n.ref, from: n.from, hashed: /^[0-9a-f]{64}$/.test(n.sha256 || "") })));
  expect(notes).toEqual([{ text: "The dog ran off its leash and bit my left calf.", ref: "Bitten by a dog: What happened", from: "window", hashed: true }]);

  // Another box in the same window is not an account of what happened
  await dialog.getByLabel("Witnesses").fill("My neighbor Sam saw all of it from his porch.");
  await dialog.getByLabel("Witnesses").blur();
  // Writing more in the box changes the same note, and Testify keeps what it said before
  await dialog.getByLabel("What happened").fill("The dog ran off its leash and bit my left calf. The owner watched.");
  await dialog.getByLabel("What happened").blur();
  await expect.poll(() => page.evaluate(() => caseData.testify[0].text)).toContain("The owner watched.");
  notes = await page.evaluate(() => ({ count: caseData.testify.length, before: caseData.testify[0].history.map(h => h.before.text), statements: Testimony.all(caseData).map(s => s.text) }));
  expect(notes).toEqual({ count: 1, before: ["The dog ran off its leash and bit my left calf."], statements: ["The dog ran off its leash and bit my left calf. The owner watched."] });
});

test("a dated row added from a one-line What happened box is a Testify note of its own, dated that day", async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => { startEmptyCase(); normalizeCaseData(); saveCaseState(); renderAll(); setPack("disputes", true); openLandlordEntry(); });
  const dialog = page.locator("dialog.app-dialog:has(.lne-add)");
  const add = async (day, what) => {
    await dialog.locator("#lneDate").fill(day);
    await dialog.locator("#lneWhat").fill(what);
    await dialog.locator('[data-lne-act="entry"]').click();
  };
  await add("2026-03-02", "He walked in while I was asleep and left the door open.");
  await expect(page.getByText("Kept in Testify too (T1)")).toBeVisible();
  await add("2026-03-09", "He came in again with a contractor, no notice at all.");
  await expect.poll(() => page.evaluate(() => (caseData.testify || []).length)).toBe(2);
  // A row with nothing written about it makes no note, and neither does the window refusing the row
  await dialog.locator("#lneWhat").fill("No date on this one, so the window may not take it.");
  await dialog.locator('[data-lne-act="entry"]').click();
  await page.waitForTimeout(300);
  const out = await page.evaluate(() => ({ notes: caseData.testify.map(n => [n.text, n.at, n.from, /What happened$/.test(n.ref)]), rows: (caseData.landlordEntry || caseData.landlord_entry || {}).entries?.length }));
  expect(out.notes.slice(0, 2)).toEqual([["He walked in while I was asleep and left the door open.", "2026-03-02", "window-row", true], ["He came in again with a contractor, no notice at all.", "2026-03-09", "window-row", true]]);
  expect(out.notes.length).toBe(out.rows === 3 ? 3 : 2);
});

test("a window that keeps many records makes one Testify note per record, dated the record's day (#1428)", async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => { startEmptyCase(); normalizeCaseData(); saveCaseState(); renderAll(); openRecoveryDiary(); });
  const diary = page.locator("dialog.app-dialog", { hasText: "Recovery diary" });
  const form = diary.getByRole("group", { name: "New entry" });
  // Two days in the diary: two notes, each dated its day
  await form.getByLabel("Day").fill("2026-03-02");
  await form.getByLabel("What I couldn't do").fill("Could not lift my daughter or carry the groceries in.");
  await form.getByLabel("Pain (0 to 10)").click();
  await expect(page.getByText("Kept in Testify too (T1)")).toBeVisible();
  await form.getByRole("button", { name: "Add the day" }).click();
  await diary.getByText("New day", { exact: true }).click();
  await diary.getByRole("group", { name: "New entry" }).getByLabel("Day").fill("2026-03-03");
  await diary.getByRole("group", { name: "New entry" }).getByLabel("What I couldn't do").fill("Could not drive to work; my sister took me.");
  await diary.getByRole("group", { name: "New entry" }).getByLabel("Pain (0 to 10)").click();
  await expect(page.getByText("Kept in Testify too (T2)")).toBeVisible();
  let notes = await page.evaluate(() => caseData.testify.map(n => ({ text: n.text, ref: n.ref, at: n.at })));
  expect(notes).toEqual([
    { text: "Could not lift my daughter or carry the groceries in.", ref: "Recovery diary: What I couldn't do (2026-03-02)", at: "2026-03-02" },
    { text: "Could not drive to work; my sister took me.", ref: "Recovery diary: What I couldn't do (2026-03-03)", at: "2026-03-03" }]);
  // Writing more for the same day changes that day's note
  await diary.getByRole("group", { name: "New entry" }).getByLabel("What I couldn't do").fill("Could not drive to work; my sister took me both ways.");
  await diary.getByRole("group", { name: "New entry" }).getByLabel("Pain (0 to 10)").click();
  await expect.poll(() => page.evaluate(() => caseData.testify[1].text)).toContain("both ways");
  expect(await page.evaluate(() => caseData.testify.length)).toBe(2);
  await page.evaluate(() => document.querySelector("dialog[open]").close());

  // A call in Correspondence: the note is named for the day and who it was with
  await page.evaluate(() => { openCorrespondence(); });
  const corr = page.locator("dialog.app-dialog", { hasText: "Correspondence and conferences" });
  await corr.getByLabel("Date").fill("2026-04-10");
  await corr.getByLabel("With").fill("Dana Reed");
  await corr.getByLabel("What was said or agreed").fill("She agreed to send the missing bank statements by Friday.");
  await corr.getByLabel("Topic").click();
  await expect(page.getByText("Kept in Testify too (T3)")).toBeVisible();
  expect(await page.evaluate(() => { const n = caseData.testify[2]; return [n.ref, n.at, n.from]; })).toEqual(["Correspondence and conferences: What was said or agreed (2026-04-10, Dana Reed)", "2026-04-10", "window"]);
});

test("a one-line box a window marks as your own account makes a Testify note when the row is added, not when you back out (#1428)", async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => { startEmptyCase(); normalizeCaseData(); saveCaseState(); renderAll(); setPack("disputes", true); openCareVisits(); });
  const care = page.locator("dialog.app-dialog", { hasText: "Care visits" });
  // Backing out keeps nothing
  await care.getByRole("button", { name: "Log a visit" }).click();
  await care.getByLabel("What was done").fill("Physical therapy for the shoulder, forty minutes.");
  await care.getByRole("button", { name: "Cancel" }).click();
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => (caseData.testify || []).length)).toBe(0);
  // Adding the visit keeps what was done, dated the visit's day
  await care.getByRole("button", { name: "Log a visit" }).click();
  await care.getByLabel("Day").fill("2026-05-04");
  await care.getByLabel("Provider").fill("Riverside PT");
  await care.getByLabel("What was done").fill("Physical therapy for the shoulder, forty minutes.");
  await care.getByRole("button", { name: "Add the visit" }).click();
  await expect(page.getByText("Kept in Testify too (T1)")).toBeVisible();
  expect(await page.evaluate(() => caseData.testify.map(n => [n.text, n.ref, n.at, n.from]))).toEqual([["Physical therapy for the shoulder, forty minutes.", "Care visits: What was done", "2026-05-04", "window-row"]]);
});

test("what the jury saw (mistrial) and a witness-rule violation are Testify notes when logged (#1428)", async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => { startEmptyCase(); normalizeCaseData(); saveCaseState(); renderAll(); setPack("trial", true); openMistrial(); });
  const mi = page.locator("dialog.app-dialog", { hasText: "Ask for a mistrial" });
  await mi.locator("[data-mi-new-day]").fill("2026-06-09");
  await mi.locator("[data-mi-new-what]").fill("Their lawyer told the jury my insurance already paid for the repairs.");
  await mi.locator("[data-mi-add]").click();
  await expect(page.getByText("Kept in Testify too (T1)")).toBeVisible();
  await mi.getByRole("button", { name: "Close" }).click();
  await page.evaluate(() => { openRuleOfWitnesses(); });
  const rw = page.locator("dialog.app-dialog", { hasText: "Exclude witnesses from the courtroom" });
  await rw.locator("[data-rw-new]").fill("Their witness sat in the gallery during my testimony.");
  await rw.locator("[data-rw-add]").click();
  await expect(page.getByText("Kept in Testify too (T2)")).toBeVisible();
  expect(await page.evaluate(() => caseData.testify.map(n => [n.text, n.ref, n.at || null, n.from]))).toEqual([
    ["Their lawyer told the jury my insurance already paid for the repairs.", "Ask for a mistrial: What the jury saw or heard", "2026-06-09", "window-row"],
    ["Their witness sat in the gallery during my testimony.", "Exclude witnesses from the courtroom: What happened", null, "window-row"]]);
});
