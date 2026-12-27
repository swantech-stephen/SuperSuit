// Dates cut from UTC timestamps (#1415), the last places: a comment in the deadline digest and a public-records
// finding handed to the model are dated the day it was where the person is, not the next day.
process.env.TZ = "America/Los_Angeles";
const test = require("node:test");
const assert = require("node:assert");
const DeadlineDigest = require("../modules/deadline-digest");
const CaseComments = require("../modules/case-comments");
const RecordConflicts = require("../modules/record-conflicts");

// 8:30 in the evening of May 12 in Los Angeles
const EVENING = "2026-05-13T03:30:00.000Z";

test("a comment written in the evening is listed in the digest under that day", () => {
  const c = {};
  CaseComments.start(c, { kind: "exhibit", item: "ex1", label: "Exhibit 1", author: "sam@example.com", text: "@dana@example.com please look at page 2", at: EVENING });
  const mentions = CaseComments.mentionsFor(c, "dana@example.com");
  assert.equal(mentions.length, 1);
  const out = DeadlineDigest.build(c, { now: new Date("2026-05-13T18:00:00Z"), me: "dana@example.com" });
  assert.deepEqual(out.mentions.map(m => m.date), ["2026-05-12"]);
});

test("a finding saved in the evening is dated that day for the model; a plain date is kept as written", () => {
  const person = { records: [{ id: "r1", title: "Property record", summary: "12 Oak St", source: "County assessor", at: EVENING }, { id: "r2", title: "License", source: "State board", at: "2026-05-13" }] };
  const [a, b] = RecordConflicts.findings({}, person);
  assert.match(a.text, /found 2026-05-12\)/);
  assert.match(b.text, /found 2026-05-13\)/);
});
