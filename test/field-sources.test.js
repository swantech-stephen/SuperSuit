const test = require("node:test");
const assert = require("node:assert");
const F = require("../modules/field-sources");

const docs = [{ ref: "Exhibit 1", pages: 3 }, { ref: "Answer", pages: 1 }];

test("a box is pinned to a page, listed, changed and unpinned", () => {
  const c = {};
  const k = F.key("  Airline refund ", "Fare paid:");
  assert.strictEqual(k, "Airline refund: Fare paid");
  assert.deepStrictEqual(F.set(c, k, { ref: "exhibit 1", page: "2", value: "412.00" }, docs), { pin: { ref: "Exhibit 1", page: 2, value: "412.00" } });
  assert.strictEqual(F.cite(F.get(c, k)), "Exhibit 1, Pg 2");
  assert.deepStrictEqual(F.list(c), [{ field: k, source: "Exhibit 1, Pg 2", value: "412.00" }]);
  // no page: the whole document
  assert.strictEqual(F.cite(F.set(c, k, { ref: "Answer" }, docs).pin), "Answer");
  assert.strictEqual(F.remove(c, k), true);
  assert.strictEqual(F.remove(c, k), false);
  assert.deepStrictEqual(F.list(c), []);
});

test("a page or a document that isn't there is refused and nothing is kept", () => {
  const c = {};
  assert.strictEqual(F.set(c, "W: Amount", { ref: "Exhibit 9", page: 1 }, docs).error, "No document here is called Exhibit 9.");
  assert.strictEqual(F.set(c, "W: Amount", { ref: "Exhibit 1", page: 4 }, docs).error, "Exhibit 1 has 3 pages.");
  assert.strictEqual(F.set(c, "W: Amount", { ref: "Answer", page: "x" }, docs).error, "Answer has 1 page.");
  assert.ok(F.set(c, "", { ref: "Answer" }, docs).error);
  assert.deepStrictEqual(F.list(c), []);
  assert.strictEqual(F.key("Window", ""), "");
});

test("a pin made for one value is stale once the box holds another", () => {
  const pin = { ref: "Exhibit 1", page: 1, value: "412.00" };
  assert.strictEqual(F.stale(pin, "412"), false);
  assert.strictEqual(F.stale(pin, "$412.00"), false);
  assert.strictEqual(F.stale(pin, "431.50"), true);
  assert.strictEqual(F.stale(pin, ""), false);                      // an emptied box isn't a new value
  assert.strictEqual(F.stale({ ref: "Exhibit 1" }, "431.50"), false);   // pinned with no value recorded
  assert.strictEqual(F.stale({ ref: "Exhibit 1", value: "2026-03-02" }, "2026-03-09"), true);
});

test("the pins of one window, for a draft made from it", () => {
  const c = {};
  F.set(c, "Airline refunds and delays: Fare paid", { ref: "Exhibit 1", page: 1, value: "412.00" }, docs);
  F.set(c, "Airline refunds and delays: Flight date", { ref: "Exhibit 1", page: 2 }, docs);
  F.set(c, "Loans and debts: Balance ($)", { ref: "Answer" }, docs);
  assert.deepStrictEqual(F.forWindow(c, "Airline refunds and delays"), [
    { key: "Airline refunds and delays: Fare paid", label: "Fare paid", source: "Exhibit 1, Pg 1", value: "412.00" },
    { key: "Airline refunds and delays: Flight date", label: "Flight date", source: "Exhibit 1, Pg 2" }]);
  assert.deepStrictEqual(F.forWindow(c, ""), []);
  assert.deepStrictEqual(F.forWindow(c, "Airline"), []);   // a title is matched whole
});
