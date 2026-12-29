// Run with: npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const AW = require("../modules/agent-watch");

const base = () => ({
  caseInfo: { judge: "", court: "Example County Superior Court" },
  timeline: [{ uid: "a", event: "Storage unit emptied", status: "Pending", response: "" }, { uid: "b", event: "Notice given", status: "Denied" }],
  interrogatories: [{ id: "i1", text: "Identify who signed the lease." }],
  exhibits: [{ id: "Exhibit 1", userDescription: "Lease", pages: [{ text: "x".repeat(5000), imageBase64: "data:image/png;base64,AAAA" }] }],
  chatMessages: [{ role: "user", content: "hi" }]
});

test("a changed field is named with its value before and after", () => {
  const before = AW.snapshot(base());
  const c = base();
  c.timeline[0].status = "Admitted";
  c.timeline[0].response = "Admit.";
  const d = AW.diff(before, AW.snapshot(c));
  assert.equal(d.length, 1);
  assert.equal(d[0].label, "Fact 1");
  assert.equal(d[0].what, "changed");
  assert.equal(d[0].area, "timeline");
  assert.equal(d[0].index, 0);
  assert.deepEqual(d[0].fields, [{ name: "status", before: "Pending", after: "Admitted" }, { name: "response", before: "", after: "Admit." }]);
  assert.equal(AW.changeLine(d[0]), "Fact 1 changed: status, response");
});

test("added and removed items, case details, and nothing for the chat or page images", () => {
  const before = AW.snapshot(base());
  const c = base();
  c.interrogatories.push({ id: "i2", text: "State when the invoice was paid." });
  c.timeline.pop();
  c.caseInfo.judge = "Hon. A. Judge";
  c.chatMessages.push({ role: "assistant", content: "hello" });
  c.caseHash = "0d5fca237644ee";
  c.exhibits[0].pages[0].imageBase64 = "data:image/png;base64,BBBB";
  const d = AW.diff(before, AW.snapshot(c));
  const by = what => d.filter(x => x.what === what);
  assert.equal(by("added")[0].label, "Interrogatory 2");
  assert.match(by("added")[0].words, /invoice/);
  assert.equal(by("removed")[0].label, "Fact 2");
  const info = d.find(x => x.key === "caseInfo");
  assert.deepEqual(info.fields, [{ name: "judge", before: "", after: "Hon. A. Judge" }]);
  assert.equal(info.field, "judge");
  assert.equal(d.length, 3);
  assert.ok(!JSON.stringify(AW.snapshot(c)).includes("BBBB"), "no page image in the copy");
});

test("an exhibit is called by its own name, and a new page shows as a count", () => {
  const before = AW.snapshot(base());
  const c = base();
  c.exhibits[0].pages.push({ text: "second" });
  c.exhibits[0].aiSummary = "A one-year lease.";
  const d = AW.diff(before, AW.snapshot(c));
  assert.equal(d[0].label, "Exhibit 1");
  assert.deepEqual(d[0].fields.map(f => f.name).sort(), ["aiSummary", "pages"]);
});

test("no change, no entries; many changes are cut and counted", () => {
  assert.deepEqual([...AW.diff(AW.snapshot(base()), AW.snapshot(base()))], []);
  const c = base();
  c.timeline = Array.from({ length: 80 }, (_, i) => ({ uid: `n${i}`, event: `Fact ${i}` }));
  const d = AW.diff(AW.snapshot(base()), AW.snapshot(c));
  assert.equal(d.length, 60);
  assert.equal(d.more, 22);
});

test("the pages a call names", () => {
  assert.deepEqual(AW.pagesOf({ page: "Exhibit 3, Pg 2" }), ["Exhibit 3, Pg 2"]);
  assert.deepEqual(AW.pagesOf({ document: "Discovery 3", pages: [2, 3] }), ["Discovery 3, Pg 2", "Discovery 3, Pg 3"]);
  assert.deepEqual(AW.pagesOf({ exhibitId: "Exhibit 12" }), ["Exhibit 12, Pg 1"]);
  assert.deepEqual(AW.pagesOf({ kind: "admissions", responses: [{ request: 35, page: "Discovery 3, Pg 4" }, { request: 36, page: "Discovery 3, Pg 4" }] }), ["Discovery 3, Pg 4"]);
  assert.deepEqual(AW.pagesOf({}), []);
  assert.deepEqual(AW.pagesOf(null), []);
});

test("a headline says what the call is about; long text is cut", () => {
  assert.equal(AW.headline("read_pages", { document: "Discovery 3", pages: [1, 2] }), "read pages · Discovery 3 · pages 1, 2");
  assert.equal(AW.headline("propose_responses", { kind: "admissions", responses: [{}, {}] }), "propose responses · admissions · 2 responses");
  assert.equal(AW.headline("whats_next"), "whats next");
  assert.equal(AW.headline("working_note", { note: "Checking the request against the served responses." }), "Note: Checking the request against the served responses.");
  assert.deepEqual(AW.pagesOf({ note: "x", about: "Discovery 3, Pg 4" }), ["Discovery 3, Pg 4"]);
  const t = AW.asText({ a: "x".repeat(200) }, 50);
  assert.match(t, /more characters\)$/);
  assert.equal(AW.asText(undefined), "");
});
