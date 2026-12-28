// Fields and animals (#1071): a field with a spraying record and its CSV; animals with a treatment, the withdrawal
// time in Deadlines, and a warning when one is sold before it ends
const { test, expect, openApp } = require("./helpers");

test("fields: add a field, log spraying, download the application record", async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => { startEmptyCase(); MatterType.set(caseData, "farm"); applyMatterType(); renderAll(); });
  await page.locator("details.menu[data-records-only] > summary").click();
  await page.locator(".menu-item", { hasText: "Fields and animals" }).click();
  const dlg = page.locator("dialog[open]").last();
  await dlg.locator("[data-fd-add]").click();
  await expect(dlg.locator("[role=alert]")).toContainText("Give the field a name");
  await dlg.locator("[data-fd-name]").fill("North 40");
  await dlg.locator("[data-fd-acres]").fill("41.5");
  await dlg.locator("[data-fd-fsa]").fill("F1234 T567 Fld 3");
  await dlg.locator("[data-fd-add]").click();
  await expect(dlg.locator(".fl-fields")).toContainText("North 40 · 41.5 acres");
  await dlg.locator("[data-fl-date]").fill("2026-05-20");
  await dlg.locator("[data-fl-what]").selectOption("applied");
  await expect(dlg.locator("[data-fl-date]")).toHaveValue("2026-05-20");
  await expect(dlg).toContainText("restricted-use pesticide");
  await dlg.locator("[data-fl-crop]").fill("Corn");
  await dlg.locator("[data-fl-add]").click();
  await expect(dlg.locator("[role=alert]")).toContainText("Name the product applied");
  await expect(dlg.locator("[data-fl-crop]")).toHaveValue("Corn");
  await expect(dlg.locator("[data-fl-date]")).toHaveValue("2026-05-20");
  await dlg.locator("[data-fl-product]").fill("Atrazine 4L");
  await dlg.locator("[data-fl-epa]").fill("100-497");
  await dlg.locator("[data-fl-amount]").fill("41.5 qt");
  await dlg.locator("[data-fl-applicator]").fill("J. Doe");
  await dlg.locator("[data-fl-add]").click();
  await expect(dlg.locator(".fl-table tbody tr")).toHaveCount(1);
  await expect(dlg.locator(".fl-table")).toContainText("EPA 100-497");
  const [dl] = await Promise.all([page.waitForEvent("download"), dlg.locator("[data-fl-csv]").click()]);
  const csv = require("fs").readFileSync(await dl.path(), "utf8");
  expect(csv).toContain("2026-05-20,North 40,F1234 T567 Fld 3,Corn,Atrazine 4L,100-497,41.5 qt,,41.5,J. Doe,,");
});

test("animals: treat two, the withdrawal shows in Deadlines, selling one early warns", async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => { startEmptyCase(); MatterType.set(caseData, "farm"); applyMatterType(); renderAll(); openFarmLogs("animals"); });
  const dlg = page.locator("dialog[open]").last();
  for (const tag of ["104", "105"]) {
    await dlg.locator("[data-an-tag]").fill(tag);
    await dlg.locator("[data-an-species]").fill("Cattle");
    await dlg.locator("[data-an-add]").click();
    await expect(dlg.locator(".fl-note")).toContainText("Animal added");
    if (tag === "104") await dlg.locator(".fl-add summary").click();
  }
  await expect(dlg.locator(".fl-herd tbody tr")).toHaveCount(2);
  await dlg.locator("[data-an-pick]").first().check();
  await dlg.locator("[data-an-pick]").nth(1).check();
  await dlg.locator("[data-tx-product]").fill("Oxytetracycline");
  await dlg.locator("[data-tx-dose]").fill("10 ml");
  await dlg.locator("[data-tx-meat]").fill("28");
  await dlg.locator("[data-tx-add]").click();
  await expect(dlg.locator(".fl-withdraw li")).toHaveCount(2);
  await expect(dlg.locator(".fl-withdraw")).toContainText("meat until");
  await expect(page.locator("#deadlinesList")).toContainText("Meat withdrawal ends: 104 (Oxytetracycline)");
  await dlg.screenshot({ path: process.env.SHOT || "/dev/null" }).catch(() => {});
  await dlg.locator("tr", { hasText: "104" }).locator("[data-an-gone]").click();
  await expect(dlg.locator(".fl-note")).toContainText("meat withdrawal time runs until");
  await expect(dlg.locator(".fl-herd tbody tr")).toHaveCount(1);
});

// The assistant names the field and the animal the way a person would, and the work in its plain word
test("the farm_logs tool takes a field and an animal by name", async ({ page }) => {
  await openApp(page);
  const out = await page.evaluate(async () => {
    loadSampleMatter("farm");
    await new Promise(r => setTimeout(r, 300));
    const run = ChatAgent.createRun("agent");
    const call = async a => (await AgentTools.call("farm_logs", a, { run, caseData, subagent: null, inPool: false, claimEdit: () => ChatAgent.claimEdit(run), fail: error => ({ result: { error } }) })).result;
    const logged = await call({ action: "log_field", field: "the kitchen garden", what: "harvest", date: "2026-12-20", crop: "Kale", yieldText: "40 lb" });
    const none = await call({ action: "log_field", field: "back forty", what: "harvest", date: "2026-12-20" });
    const treated = await call({ action: "treat", animal: "Bessie", product: "Example wormer", date: "2026-12-20", meatDays: 14 });
    const noAnimal = await call({ action: "treat", animals: ["Daisy"], product: "Example wormer", date: "2026-12-20" });
    const last = caseData.farm.fieldLog.find(e => e.id === logged.id);
    const tx = caseData.farm.treatments.find(t => t.id === treated.id);
    return { ok: logged.ok, field: FarmLogs.fieldOf(caseData, last.fieldId).name, what: last.what, none: none.error, tag: FarmLogs.animalOf(caseData, tx.animalIds[0]).tag, noAnimal: noAnimal.error };
  });
  expect(out.ok).toBe(true);
  expect(out.field).toBe("Kitchen garden");
  expect(out.what).toBe("harvested");
  expect(out.none).toBe('No field called "back forty". There are: North field, Creek pasture (leased), Kitchen garden.');
  expect(out.tag).toBe("Bessie");
  expect(out.noAnimal).toContain('No animal called "daisy". There are: Bessie, Clover, Flock A.');
});
