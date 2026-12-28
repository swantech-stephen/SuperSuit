// Say it once (#1513): what is typed in one window's box is remembered and offered for the same box elsewhere.
const test = require("node:test");
const assert = require("node:assert");
const B = require("../modules/box-memory");

test("a label's key: the thing it asks for", () => {
  for (const l of ["Landlord", "Landlord's name:", "Landlord (who you pay)", "The landlord", "Landlord or manager", "Landlord or company *"]) assert.strictEqual(B.key(l), "landlord", l);
  assert.strictEqual(B.key("Your name"), "your name");
  assert.strictEqual(B.key("Company name"), "company");
  assert.strictEqual(B.key("Insurance company"), "insurance company");
  assert.strictEqual(B.key("County or city"), "county or city");   // "county" alone could be anyone's
});

test("which boxes are worth remembering", () => {
  const yes = l => B.worth({ label: l, kind: "text", type: "text" });
  assert.ok(yes("Employer") && yes("Claim number") && yes("Your name") && yes("Property address") && yes("VIN"));
  for (const l of ["Name", "To", "From", "Notes", "Amount", "Full name", "First name", "Address", "Search", ""]) assert.ok(!yes(l), l);
  for (const l of ["Password", "Card number", "Social Security number", "Bank routing number", "Date of birth", "API key"]) assert.ok(!yes(l), l);
  assert.ok(!B.worth({ label: "Employer", kind: "date" }) && !B.worth({ label: "Employer", kind: "long text" }) && !B.worth({ label: "Employer", kind: "amount" }));
  assert.ok(!B.worth({ label: "Employer", kind: "text", type: "number" }) && !B.worth({ label: "Employer", kind: "text", secret: true }));
  assert.ok(B.counts("Unpaid wages") && !B.counts("AI settings") && !B.counts("Account security") && !B.counts("Connect Claude Code") && !B.counts(""));
});

test("remembered in one window, offered in another, never in the same one", () => {
  const c = {};
  const box = (label, value = "", extra = {}) => ({ label, value, kind: "text", type: "text", ...extra });
  assert.strictEqual(B.remember(c, box("Employer", "  Harbor  Freight Lines LLC "), "Unpaid wages", 1000), "kept");
  assert.deepStrictEqual(c.boxMemory.employer, { label: "Employer", value: "Harbor Freight Lines LLC", window: "Unpaid wages", at: new Date(1000).toISOString() });
  assert.strictEqual(B.remember(c, box("Employer", "Harbor Freight Lines LLC"), "Severance", 2000), "");   // nothing new
  // not kept: a paragraph, one letter, a small bare number, a settings window, a vague label
  assert.strictEqual(B.remember(c, box("Claim number", "x".repeat(81)), "Unpaid wages"), "");
  assert.strictEqual(B.remember(c, box("Claim number", "7"), "Unpaid wages"), "");
  assert.strictEqual(B.remember(c, box("Days worked", "12"), "Unpaid wages"), "");
  assert.strictEqual(B.remember(c, box("Model", "some-model"), "AI settings"), "");
  assert.strictEqual(B.remember(c, box("Name", "Dana"), "Unpaid wages"), "");
  assert.strictEqual(B.remember(c, box("Claim number", "WC-2026-004417"), "Workers' compensation", 3000), "kept");
  assert.deepStrictEqual(Object.keys(c.boxMemory), ["employer", "claim number"]);

  const boxes = [box("Employer's name"), box("Claim number", "already typed"), box("Employer or agency"), box("Started", "", { kind: "date" }), box("Supervisor")];
  const names = ["Employer's name", "Claim number", "Employer or agency", "Started", "Supervisor"];
  assert.deepStrictEqual(B.recall(c, boxes, { window: "Severance", names }), [{ box: "Employer's name", value: "Harbor Freight Lines LLC", why: "as in Unpaid wages" }]);
  assert.deepStrictEqual(B.recall(c, boxes, { window: "Unpaid wages", names }), []);
  assert.deepStrictEqual(B.recall(c, boxes, { window: "Severance", names, skip: new Set(["Employer's name"]) }), []);
  assert.deepStrictEqual(B.recall(c, boxes, { window: "AI settings", names }), []);
  assert.deepStrictEqual(B.recall({}, boxes, { window: "Severance", names }), []);

  // cleared where it was typed: forgotten; cleared somewhere else: kept
  assert.strictEqual(B.remember(c, box("Employer", ""), "Severance"), "");
  assert.strictEqual(B.remember(c, box("Employer", ""), "Unpaid wages"), "forgotten");
  assert.ok(!c.boxMemory.employer);
  assert.strictEqual(B.forget(c, "Claim number:"), true);
  assert.strictEqual(B.forget(c, "Claim number"), false);
  assert.deepStrictEqual(B.list(c), []);
});

test("the newest value wins and the oldest are dropped past the limit", () => {
  const c = {};
  for (let i = 0; i < B.MAX + 5; i++) B.remember(c, { label: `Thing ${String.fromCharCode(97 + (i % 26))}${Math.floor(i / 26)} code`, value: `value ${i}`, kind: "text" }, "Window", 1000 + i);
  assert.strictEqual(Object.keys(c.boxMemory).length, B.MAX);
  assert.ok(!B.list(c).some(m => m.value === "value 0") && B.list(c)[0].value === `value ${B.MAX + 4}`);
  B.remember(c, { label: "Employer", value: "First", kind: "text" }, "A", 5000);
  B.remember(c, { label: "Employer", value: "Second", kind: "text" }, "B", 6000);
  assert.strictEqual(c.boxMemory.employer.value, "Second");
  assert.strictEqual(c.boxMemory.employer.window, "B");
});

test("the person's say: off for the matter, forget all", () => {
  const c = {};
  const box = (label, value = "") => ({ label, value, kind: "text" });
  B.remember(c, box("Employer", "Harbor Freight Lines LLC"), "Unpaid wages");
  assert.strictEqual(B.setOff(c, true), true);
  assert.strictEqual(B.remember(c, box("Landlord", "Harbor Homes LLC"), "Security deposit"), "");
  assert.deepStrictEqual(B.recall(c, [box("Employer")], { window: "Severance" }), []);
  assert.strictEqual(B.list(c).length, 1);   // what was remembered stays until forgotten
  assert.strictEqual(B.setOff(c, false), false);
  assert.ok(!("sayItOnceOff" in c));
  assert.strictEqual(B.recall(c, [box("Employer")], { window: "Severance" }).length, 1);
  assert.strictEqual(B.forgetAll(c), 1);
  assert.ok(!("boxMemory" in c));
  assert.ok(!B.counts("Say it once: what is remembered"));
});

test("an email or a phone is never remembered, nor anything typed in a sharing window", () => {
  const c = {};
  assert.strictEqual(B.worth({ label: "Email address", value: "someone@example.test", kind: "text" }), false);
  assert.strictEqual(B.worth({ label: "Landlord phone", value: "(404) 555-0100", kind: "text" }), false);
  assert.strictEqual(B.worth({ label: "Contact", value: "someone@example.test", kind: "text", type: "email" }), false);
  assert.ok(!B.counts("People with access"));
  assert.ok(!B.counts("Cases shared with me"));
  assert.ok(B.counts("Disability access"));
  assert.strictEqual(B.remember(c, { label: "Employer", value: "Harbor Freight Lines LLC", kind: "text" }, "People with access"), "");
  assert.ok(!("boxMemory" in c));
});
