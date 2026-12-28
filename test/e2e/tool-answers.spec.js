// Every agent tool, called with nothing and with every argument filled, answers in words a model can act on: never
// with a code error ("x is not a function", "Cannot read properties of undefined"). In Ask mode on an empty matter
// and on a sample one (a tool that reads a list can trip on a matter that has none), and in Agent mode on the
// sample, where the tools go on to change things; the matter is put back after each tool.
const { test, expect, openApp } = require("./helpers");

const CRASH = /is not a function|is not defined|Cannot read prop|Cannot set prop|of undefined|of null|is not iterable|is not a constructor|Unexpected token|Maximum call stack|undefined is not|null is not|\[object Object\]|\bNaN\b/;

for (const [matter, mode] of [["empty", "chat"], ["sample", "chat"], ["sample", "agent"]]) {
  test(`no tool answers with a code error on ${matter === "empty" ? "an empty" : "a sample"} matter, in ${mode === "chat" ? "Ask" : "Agent"} mode`, async ({ page }) => {
    test.setTimeout(300_000);
    page.on("dialog", d => d.dismiss().catch(() => {}));
    await openApp(page);
    await page.evaluate(m => {
      if (m === "sample") { caseData = JSON.parse(JSON.stringify(DemoCases.DEMO_CASES.pigs.data)); caseData.isSample = false; }
      else startEmptyCase();
      normalizeCaseData(); renderAllNow();
    }, matter);
    const r = await page.evaluate(async ([crash, mode]) => {
      const CRASH = new RegExp(crash);
      const DAY = "2031-07-19";
      const fill = (p, k) => p.enum ? p.enum[0] : p.type === "boolean" ? true : p.type === "integer" || p.type === "number" ? 2
        : p.type === "array" ? [p.items && p.items.type === "object" ? Object.fromEntries(Object.entries(p.items.properties || {}).map(([kk, pp]) => [kk, fill(pp, kk)])) : p.items && p.items.enum ? p.items.enum[0] : "Exhibit 1"]
        : p.type === "object" ? Object.fromEntries(Object.entries(p.properties || {}).map(([kk, pp]) => [kk, fill(pp, kk)]))
        : /date|On$|^due|^from$|^to$|deadline/i.test(k) ? DAY : /exhibit|document/i.test(k) ? "Exhibit 1" : /amount|rate|hours/i.test(k) ? "25" : "Some words";
      const bad = [];
      const tools = AgentTools.all();
      const keep = JSON.stringify(caseData);
      for (const t of tools) {
        for (const filled of [false, true]) {
          const args = filled ? Object.fromEntries(Object.entries((t.parameters || {}).properties || {}).map(([k, p]) => [k, fill(p, k)])) : {};
          const run = mode === "agent" ? ChatAgent.createRun("agent", { ...agentLimits() }) : ChatAgent.createRun("chat");
          let res;
          try {
            res = await Promise.race([
              AgentTools.call(t.name, args, { run, caseData, subagent: null, inPool: false, claimEdit: () => ChatAgent.claimEdit(run), fail: error => ({ result: { error } }) }),
              new Promise(done => setTimeout(() => done({ result: {} }), 3000))
            ]);
          } catch (e) { res = { result: { error: String(e && e.message) } }; }
          const said = [res && res.result && res.result.error, res && res.step && res.step.text].filter(x => typeof x === "string").join(" | ");
          if (CRASH.test(said)) bad.push(`${t.name}${filled ? " (filled)" : ""}: ${said.slice(0, 160)}`);
          document.querySelectorAll("dialog[open]").forEach(d => { try { d.close(); } catch {} });
        }
        caseData = JSON.parse(keep);
      }
      return { tools: tools.length, bad };
    }, [CRASH.source, mode]);
    expect(r.bad).toEqual([]);
    expect(r.tools).toBeGreaterThan(400);
  });
}
