const { test, expect, openApp } = require("./helpers");

// The case keeps money in cents. A tool's answer that says "expenses": 333415 gets read as $333,415, so the records
// tools that add things up answer in dollars (cents: [...] on the tool; agent-tool-registry.js).
test("the records tools answer with money in dollars, not bare cents", async ({ page }) => {
  await openApp(page);
  const out = await page.evaluate(async () => {
    loadSampleMatter("farm");
    await new Promise(r => setTimeout(r, 300));
    const run = ChatAgent.createRun("chat");
    const call = async (name, a = {}) => (await AgentTools.call(name, a, { run, caseData, subagent: null, inPool: false, claimEdit: () => ChatAgent.claimEdit(run), fail: error => ({ result: { error } }) })).result;
    const tax = await call("tax_packet", { year: "2026" }), proof = await call("proof_packet"), sales = await call("sales_log"), truck = await call("vehicle_log"), binder = await call("emergency_binder");
    // no whole number of a thousand or more is left under a name that means money
    const bare = [];
    const walk = (v, path, key) => {
      if (Array.isArray(v)) v.forEach(x => walk(x, `${path}[]`, key));
      else if (v && typeof v === "object") Object.keys(v).forEach(k => walk(v[k], `${path}.${k}`, k));
      else if (typeof v === "number" && Number.isInteger(v) && Math.abs(v) >= 1000 && /total|amount|price|cost|premium|income|expens|money|cash|card|gross|balance|payment/i.test(key)) bare.push(`${path}=${v}`);
    };
    Object.entries({ tax, proof, sales, truck, binder }).forEach(([n, r]) => walk(r, n, ""));
    return { expenses: tax.money.expenses, upkeep: tax.equipment.upkeepTotal, moneyOut: proof.moneyOut, month: sales.thisMonth.total, price: truck.vehicle.price, premium: binder.sections.insurance[0].premium, bare, stored: typeof caseData.equipment.find(e => e.kind === "vehicle").price };
  });
  expect(out.expenses).toBe("$3,334.15");
  expect(out.upkeep).toBe("$554.95");
  expect(out.moneyOut).toMatch(/^\$[\d,]+\.\d\d$/);
  expect(out.month).toMatch(/^\$[\d,]+\.\d\d$/);
  expect(out.price).toBe("$17,800.00");
  expect(out.premium).toBe("$1,460.00");
  expect(out.bare).toEqual([]);
  expect(out.stored).toBe("number");   // the case itself still keeps its numbers
});
