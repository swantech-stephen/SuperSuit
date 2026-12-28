// Packs: a set of tools is out of the menus, the palette and the AI's tools until the matter turns it on
const { test, expect, openApp, fakeModel, sse } = require("./helpers");

test("an off pack is out of the menus; the Packs window and the palette turn it on", async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => startEmptyCase());
  // A new lawsuit: the everyday-dispute tools and farm records are off, trial is on
  await expect(page.locator("#situationsBtn")).toBeHidden();
  expect(await page.evaluate(() => Packs.list(caseData).filter(p => p.on).map(p => p.id))).toEqual(["discovery", "procedure", "motions", "trial", "judgment"]);
  expect(await page.evaluate(() => document.querySelectorAll("#situationLibrary .slib-item.pack-off").length)).toBeGreaterThan(100);

  // Ctrl+K still finds a tool in an off pack, and offers to turn the pack on
  const cmd = await page.evaluate(() => commandPaletteCommands().filter(c => c.label === "Security deposit").map(c => c.group));
  expect(cmd).toEqual(["Everyday disputes pack (off)"]);
  await page.evaluate(() => { commandPaletteCommands().find(c => c.label === "Security deposit").run(); });
  const ask = page.locator("dialog.app-dialog").filter({ hasText: "Turn on Everyday disputes?" });
  await expect(ask).toContainText("off for this matter");
  await ask.getByRole("button", { name: "Turn on Everyday disputes" }).click();
  await expect(page.locator("dialog[open]").filter({ hasText: "Security deposit" }).first()).toBeVisible();
  expect(await page.evaluate(() => [caseData.packs.disputes, document.querySelectorAll("#situationLibrary .slib-item.pack-off").length])).toEqual([true, 0]);
  await page.keyboard.press("Escape");
  await expect(page.locator("#situationsBtn")).toBeVisible();

  // The Packs window: trial off takes its headings out of Motions & trial
  await page.evaluate(() => { document.querySelectorAll("dialog[open]").forEach(d => d.close()); openPacks(); });
  const dlg = page.locator("dialog.app-dialog").filter({ has: page.locator(".packs") });
  await expect(dlg.locator(".packs-item")).toHaveCount(8);
  await expect(dlg.locator('[data-pack="disputes"]')).toBeChecked();
  if (process.env.PACKS_SHOT) await page.screenshot({ path: process.env.PACKS_SHOT });
  await dlg.locator('[data-pack="trial"]').uncheck();
  await dlg.getByRole("button", { name: "Done" }).click();
  const menu = page.locator("#workspace details.menu").filter({ has: page.locator("summary", { hasText: "Motions & trial" }) });
  await menu.locator("summary").click();
  await expect(menu.locator(".menu-heading", { hasText: "Getting ready for trial" })).toBeHidden();
  await expect(menu.locator(".menu-heading", { hasText: "Summary judgment" })).toBeVisible();
  await expect(menu.locator(".menu-item", { hasText: "Trial notebook" })).toBeHidden();
  // Case channel is under At trial but is the core's (the Records menu has it too): it stays, and so does its heading
  await expect(menu.locator(".menu-heading", { hasText: "At trial" })).toBeVisible();
  await expect(menu.locator(".menu-item", { hasText: "Case channel" })).toBeVisible();
  await expect(menu.locator(".menu-item", { hasText: "Live trial" })).toBeHidden();
  // The choice is the matter's and is saved with it
  await page.waitForTimeout(700);
  await page.reload();
  await page.waitForFunction(() => window.caseStateLoaded === true);
  expect(await page.evaluate(() => [Packs.isOn(caseData, "trial"), Packs.isOn(caseData, "disputes")])).toEqual([false, true]);
});

test("the AI isn't offered an off pack's tools, and can turn a pack on", async ({ page }) => {
  const model = await fakeModel(page);
  await openApp(page);
  await page.evaluate(() => startEmptyCase());
  await page.click("#chatLauncher");
  await page.click('#chatModeToggle [data-chat-mode="agent"]');
  model.script = toolResults => (toolResults === 0 ? sse.toolCalls([["find_tools", { need: "security deposit landlord kept" }]])
    : toolResults === 1 ? sse.toolCalls([["manage_packs", { turn_on: "disputes" }]]) : sse.text("Everyday disputes is on."));
  await page.fill("#chatInput", "My landlord kept my security deposit");
  await page.press("#chatInput", "Enter");
  await expect(page.locator("#chatMessages .chat-step").filter({ hasText: "Turned on the Everyday disputes pack" })).toBeVisible();
  const offered = model.requests[0].tools.map(t => t.function.name);
  expect(offered).not.toContain("security_deposit");
  const found = JSON.parse(model.requests[1].messages.filter(m => m.role === "tool").pop().content);
  expect(JSON.stringify(found)).not.toContain("security_deposit");
  expect(await page.evaluate(() => caseData.packs.disputes)).toBe(true);

  // From the next message on, its tools are there to find
  model.script = toolResults => (toolResults === 0 ? sse.toolCalls([["find_tools", { need: "security deposit landlord kept" }]]) : sse.text("Found it."));
  await page.fill("#chatInput", "Now help with the security deposit");
  await page.press("#chatInput", "Enter");
  await expect(page.locator("#chatMessages .chat-msg-assistant .chat-msg-content").last()).toHaveText("Found it.");
  const last = model.requests[model.requests.length - 1];
  expect(JSON.stringify(last.messages.filter(m => m.role === "tool").pop().content) + JSON.stringify(last.tools.map(t => t.function.name))).toContain("security_deposit");
});

test("a lawsuit can hide Trial and After judgment until the case gets there; a trial date brings Trial on with a notice (#1437)", async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => startEmptyCase());
  expect(await page.evaluate(() => [Packs.isOn(caseData, "trial"), Packs.isOn(caseData, "judgment")])).toEqual([true, true]);

  // The switch is in the Packs window
  await page.evaluate(() => { openPacks(); });
  const dlg = page.locator("dialog.app-dialog").filter({ has: page.locator(".packs") });
  await dlg.locator("#packsByStage").check();
  await expect(dlg.locator('[data-pack="trial"]')).not.toBeChecked();
  await expect(dlg.locator('[data-pack="judgment"]')).not.toBeChecked();
  await expect(dlg.locator('[data-pack="motions"]')).toBeChecked();
  await expect(dlg.locator(".packs-item").filter({ hasText: "Getting ready for trial" })).toContainText("comes on by itself when the case gets there");
  if (process.env.PACKS_SHOT) await page.screenshot({ path: process.env.PACKS_SHOT });
  await dlg.getByRole("button", { name: "Done" }).click();
  // their buttons are out of the menus (a window the core also has, like the case channel, stays)
  const off = () => page.evaluate(() => ["openLiveTrial", "openTrialNotebook", "openAppeal", "openMotionBuilder", "openCaseChannel"].map(fn =>
    document.querySelector(`#workspace details.menu .menu-item[onclick^="${fn}("]`).classList.contains("pack-off")));
  expect(await off()).toEqual([true, true, true, false, false]);
  await expect(page.locator(".toast")).toHaveCount(0);

  // A motion hearing changes nothing; a trial date brings the Trial tools on, and says so once
  await page.evaluate(() => { caseData.clerkCalendarEvents = [{ id: "e1", date: "2027-02-01", title: "Hearing on motion to compel", type: "Hearing" }]; applyPacks(); });
  expect(await page.evaluate(() => Packs.isOn(caseData, "trial"))).toBe(false);
  await page.evaluate(() => { caseData.clerkCalendarEvents.push({ id: "e2", date: "2027-06-07", title: "Jury trial", type: "Trial" }); applyPacks(); });
  const toast = page.locator(".toast").filter({ hasText: "Trial tools are now in the menus" });
  await expect(toast).toHaveCount(1);
  await expect(toast).toContainText("A trial date is on the calendar (Jury trial)");
  await expect(toast).toContainText("Case → More → Packs");
  expect(await off()).toEqual([false, false, true, false, false]);
  await page.evaluate(() => applyPacks());
  await expect(toast).toHaveCount(1);

  // Turning the pack off by hand wins, and the switch off puts everything back
  await page.evaluate(() => setPack("trial", false));
  expect(await page.evaluate(() => Packs.isOn(caseData, "trial"))).toBe(false);
  await page.evaluate(() => { delete caseData.packs.trial; setPacksFollowStage(false); });
  expect(await page.evaluate(() => [Packs.isOn(caseData, "trial"), Packs.isOn(caseData, "judgment")])).toEqual([true, true]);
});
