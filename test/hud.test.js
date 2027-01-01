// The HUD's readings (modules/hud.js): what the strip on the screen and the agent's heads_up tool show.
const test = require("node:test");
const assert = require("node:assert");
const Hud = require("../modules/hud");
const WorkClock = require("../modules/work-clock");
const Renewals = require("../modules/renewals");
const Testify = require("../modules/testify");

const NOW = new Date(2031, 2, 12, 14, 30); // Wednesday, March 12, 2031, 2:30 pm on this computer's clock
const gauge = (c, id) => Hud.build(c, { now: NOW }).gauges.find(g => g.id === id);

test("an empty matter reads as quiet, and reading it changes nothing", () => {
  const c = {};
  const h = Hud.build(c, { now: NOW });
  assert.deepStrictEqual(h.gauges.map(g => g.id), ["clock", "next", "waiting", "notes", "papers"]);
  assert.strictEqual(h.at, "2031-03-12T14:30");
  assert.deepStrictEqual(h.gauges.map(g => g.value), ["Off the clock", "None ahead", "Nothing", "0", "0"]);
  assert.ok(h.gauges.every(g => !g.tone));
  assert.deepStrictEqual(c, {}, "building the HUD must not make lists on the matter");
});

test("the clock: on since the punch, with today's hours and the next punches", () => {
  const c = {};
  assert.deepStrictEqual(gauge(c, "clock").punches, ["in"]);
  WorkClock.addPunch(c, { at: "2031-03-12T08:00", punch: "in", job: "Fencing" });
  let g = gauge(c, "clock");
  assert.strictEqual(g.value, "On since 08:00");
  assert.strictEqual(g.tone, "on");
  assert.strictEqual(g.job, "Fencing");
  assert.match(g.detail, /^6\.5 h today · 6\.5 h this week$/);
  assert.deepStrictEqual(g.punches, ["break", "out"]);
  WorkClock.addPunch(c, { at: "2031-03-12T12:00", punch: "break" });
  g = gauge(c, "clock");
  assert.strictEqual(g.value, "On a break");
  assert.deepStrictEqual(g.punches, ["back", "out"]);
  WorkClock.addPunch(c, { at: "2031-03-12T13:00", punch: "out" });
  assert.strictEqual(gauge(c, "clock").value, "Off the clock");
});

test("the next date: the soonest one ahead, in days, and pressing within a week", () => {
  const c = {};
  const far = Renewals.add(c, { title: "Truck registration", due: "2031-06-01" });
  assert.ok(!far.error, far.error);
  let g = gauge(c, "next");
  assert.strictEqual(g.value, "In 81 days");
  assert.match(g.detail, /^Jun 1: .*Truck registration/);
  assert.strictEqual(g.tone, "");
  Renewals.add(c, { title: "Farm insurance", due: "2031-03-15" });
  g = gauge(c, "next");
  assert.strictEqual(g.value, "In 3 days");
  assert.strictEqual(g.tone, "warn");
  Renewals.add(c, { title: "Market permit", due: "2031-03-12" });
  g = gauge(c, "next");
  assert.strictEqual(g.value, "Today");
  assert.strictEqual(g.tone, "alert");
});

test("notes today counts today's Testify notes only", () => {
  const c = {};
  Testify.add(c, { text: "Old one", at: "2031-03-10T09:00" });
  let g = gauge(c, "notes");
  assert.strictEqual(g.value, "0");
  assert.strictEqual(g.detail, "last one Mar 10");
  Testify.add(c, { text: "Hail on the north field", at: "2031-03-12T13:05" });
  g = gauge(c, "notes");
  assert.strictEqual(g.value, "1");
  assert.strictEqual(g.detail, "2 notes in all");
});

test("waiting on you and documents are counted, and the text is one line a reading", () => {
  const c = { documents: [{ id: "d1" }, { id: "d2" }] };
  Renewals.add(c, { title: "Farm insurance", due: "2031-03-13" });
  const w = gauge(c, "waiting");
  assert.strictEqual(w.value, "1");
  assert.strictEqual(w.open, "openWaitingOnYou");
  assert.strictEqual(gauge(c, "papers").value, "2");
  const lines = Hud.text(c, { now: NOW }).split("\n");
  assert.strictEqual(lines.length, 5);
  assert.match(lines[1], /^Next date: Tomorrow \(Mar 13: /);
});
