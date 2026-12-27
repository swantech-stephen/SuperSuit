// Packs: which tools are off until a matter turns them on, and that the written map matches the menus
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const Packs = require("../modules/packs");
const MatterType = require("../modules/matter-type");
const PackMap = require("../modules/pack-map");
const Gen = require("../dev tools/pack-map");

test("the written pack map matches the menus (run `npm run packs` after changing them)", () => {
  assert.deepEqual(PackMap, Gen.build());
  assert.equal(fs.readFileSync(path.join(__dirname, "..", "modules", "pack-map.js"), "utf8"), Gen.fileText(Gen.build()));
  for (const p of Packs.PACKS) assert.ok(PackMap[p.id].opens.length > 0, `${p.id} has windows`);
  assert.ok(PackMap.disputes.opens.length > 100);
  assert.ok(PackMap.disputes.tools.includes("security_deposit"));
  // The core's own buttons are in no pack, even when one sits under a pack's heading
  for (const fn of ["openPacks", "openPlugins", "openMatterType", "openCaseChannel", "openTestify"]) assert.deepEqual(Packs.packsOfOpen(fn), [], fn);
});

test("a pack is on when the matter chose it or already uses it", () => {
  const lawsuit = { matterType: "lawsuit", caseInfo: {} };
  assert.equal(Packs.isOn(lawsuit, "disputes"), false);
  assert.equal(Packs.isOn(lawsuit, "trial"), true);
  assert.equal(Packs.isOn(lawsuit, "judgment"), true);
  assert.equal(Packs.isOn(lawsuit, "farm"), false);
  assert.equal(Packs.isOn({ ...lawsuit, securityDeposit: { amount: 1200 } }, "disputes"), true);
  assert.equal(Packs.isOn({ ...lawsuit, caseInfo: { caseKind: "deposit" } }, "disputes"), true);
  assert.equal(Packs.isOn({}, "nothing-by-that-name"), true);

  const c = { matterType: "lawsuit", caseInfo: {} };
  assert.deepEqual(Packs.set(c, "disputes", true), { ok: true, id: "disputes", on: true });
  assert.equal(Packs.isOn(c, "disputes"), true);
  Packs.set(c, "trial", false);
  assert.equal(Packs.isOn(c, "trial"), false);
  assert.match(Packs.set(c, "nope", true).error, /no pack/);
  const row = Packs.list(c).find(p => p.id === "trial");
  assert.equal(row.on, false);
  assert.equal(row.chosen, true);
  assert.ok(row.windows > 10 && row.tools > 10);
});

test("an off pack's agent tools aren't offered; a tool in two packs is off only when both are", () => {
  const c = { matterType: "lawsuit", caseInfo: {} };
  const tool = name => ({ type: "function", function: { name } });
  const names = list => Packs.filterTools(c, list.map(tool)).map(t => t.function.name);
  assert.deepEqual(names(["search_case", "security_deposit", "trial_notebook", "read_order"]), ["search_case", "trial_notebook", "read_order"]);
  assert.deepEqual(Packs.packsOfTool("read_order").sort(), ["disputes", "judgment"]);
  Packs.set(c, "judgment", false);
  assert.deepEqual(names(["read_order", "bill_of_costs"]), []);
  Packs.set(c, "disputes", true);
  assert.deepEqual(names(["read_order", "security_deposit", "bill_of_costs"]), ["read_order", "security_deposit"]);
  assert.equal(Packs.offPackOfOpen(c, "openBillOfCosts"), "judgment");
  assert.equal(Packs.offPackOfOpen(c, "openOrderReader"), "");
  assert.equal(Packs.offPackOfOpen(c, "openTestify"), "");
});

test("discovery, court procedure and motions are packs a lawsuit has on; letters, records requests and the court's rules stay core", () => {
  const lawsuit = { caseInfo: {} };
  const personal = { caseInfo: { matterType: "personal" } };
  for (const id of ["discovery", "procedure", "motions"]) {
    assert.equal(Packs.isOn(lawsuit, id), true, id);
    assert.equal(Packs.isOn(personal, id), MatterType.isCourt(personal), id);
  }
  assert.equal(Packs.offPackOfOpen(personal, "openSubpoenas"), MatterType.isCourt(personal) ? "" : "discovery");
  for (const fn of Packs.CORE_OPENS) assert.deepEqual(Packs.packsOfOpen(fn), [], fn);
});

test("packs that follow the stage (#1437): Trial and After judgment wait for the case to get there, when asked", () => {
  const suit = () => ({ matterType: "lawsuit" });
  // not asked: as before, everything on from the first day
  const plain = suit();
  assert.deepEqual([Packs.isOn(plain, "trial"), Packs.isOn(plain, "judgment"), Packs.followsStage(plain)], [true, true, false]);
  // asked, on a new lawsuit: both wait; the other lawsuit packs don't
  const c = suit();
  Packs.setFollowStage(c, true);
  assert.deepEqual(["discovery", "procedure", "motions", "trial", "judgment"].map(id => Packs.isOn(c, id)), [true, true, true, false, false]);
  assert.deepEqual(Packs.list(c).filter(p => p.waiting).map(p => p.id), ["trial", "judgment"]);
  assert.ok(Packs.offTools(c).size > 0);
  assert.deepEqual(Packs.cameOn(c), []);
  // a hearing on a motion is not a trial date; "summary judgment" is not a judgment
  c.clerkCalendarEvents = [{ date: "2026-07-01", title: "Hearing on motion for summary judgment", type: "Hearing" }];
  assert.deepEqual(Packs.stage(c), { trial: "", judgment: "" });
  // a pretrial conference: Trial comes on, and is announced once
  c.clerkCalendarEvents.push({ date: "2026-09-01", title: "Pretrial conference", type: "Hearing" });
  assert.equal(Packs.isOn(c, "trial"), true);
  assert.equal(Packs.isOn(c, "judgment"), false);
  const came = Packs.cameOn(c);
  assert.deepEqual(came.map(p => [p.id, p.label]), [["trial", "Trial"]]);
  assert.match(came[0].why, /trial date is on the calendar \(Pretrial conference\)/);
  assert.deepEqual(Packs.cameOn(c), [], "said once");
  // a judgment entered: After judgment too
  c.clerkCalendarEvents.push({ date: "2026-11-01", title: "Final judgment entered", type: "Filing Date" });
  assert.deepEqual(Packs.cameOn(c).map(p => p.id), ["judgment"]);
  assert.equal(Packs.isOn(c, "judgment"), true);
  // turning it off puts everything back and forgets what was said
  Packs.setFollowStage(c, false);
  assert.deepEqual([c.packs.byStage, c.packs.said], [undefined, undefined]);
});

test("following the stage never overrides a choice, hides a tool in use, or touches another kind of matter", () => {
  const c = { matterType: "lawsuit" };
  Packs.setFollowStage(c, true);
  Packs.set(c, "trial", true);
  assert.equal(Packs.isOn(c, "trial"), true, "the person's choice wins");
  assert.equal(Packs.list(c).find(p => p.id === "trial").waiting, false);
  c.clerkCalendarEvents = [{ title: "Jury trial", type: "Trial" }];
  assert.deepEqual(Packs.cameOn(c), [], "a pack the person switched is not announced");
  Packs.set(c, "judgment", false);
  c.clerkCalendarEvents.push({ title: "Verdict" });
  assert.equal(Packs.isOn(c, "judgment"), false);
  // a trial tool already in use brings the pack on
  const used = { matterType: "lawsuit", jurySelection: { jurors: [{ name: "Juror 1" }] } };
  Packs.setFollowStage(used, true);
  assert.equal(Packs.isOn(used, "trial"), true);
  assert.match(Packs.stage(used).trial, /already in use/);
  // a farm's records: nothing to follow
  const farm = { matterType: "farm" };
  Packs.setFollowStage(farm, true);
  assert.deepEqual([Packs.isOn(farm, "trial"), Packs.isOn(farm, "farm"), Packs.cameOn(farm).length], [false, true, 0]);
});
