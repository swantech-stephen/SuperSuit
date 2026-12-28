const { test, expect, openApp } = require("./helpers");

// describe_document and set_case_details: the Edit form's boxes and the Case details form, from the assistant
test("the assistant sets a document's description and the case details, and keeps what a person wrote", async ({ page }) => {
  await openApp(page);
  const out = await page.evaluate(async () => {
    await loadSampleMatter("pigs");
    await new Promise(r => setTimeout(r, 300));
    const ctxFor = mode => { const run = ChatAgent.createRun(mode); return { run, caseData, subagent: null, inPool: false, claimEdit: () => ChatAgent.claimEdit(run), fail: error => ({ result: { error } }) }; };
    const call = async (name, a, mode = "agent") => (await AgentTools.call(name, a, ctxFor(mode))).result;
    const ex = CaseDocs.exhibits(caseData);
    ex[0].userDescription = "Imported document: IMG_0001.jpg";   // what an import leaves
    ex[1].userDescription = "My own words for this one";
    const r = {};
    r.placeholder = await call("describe_document", { document: ex[0].id, description: "Receipt for straw bales", summary: "A feed store receipt." });
    r.kept = await call("describe_document", { document: ex[1].id, description: "Something else" });
    r.keptText = ex[1].userDescription;
    r.replaced = await call("describe_document", { document: ex[1].id, description: "Something else", replace: true });
    r.missing = await call("describe_document", { document: "Exhibit 999", description: "x" });
    r.ask = await call("describe_document", { document: ex[0].id, description: "Changed in Ask mode" }, "ask");
    r.afterAsk = ex[0].userDescription;
    r.listed = DocBrowser.list(caseData).find(d => d.ref === ex[0].id);
    r.details = await call("set_case_details", { judge: "Hon. Alex Smith", caseNumber: "26-CV-0101" });
    r.judge = caseData.caseInfo.judge;
    r.same = await call("set_case_details", { judge: "Hon. Alex Smith" });
    r.none = await call("set_case_details", { color: "blue" });
    r.askDetails = await call("set_case_details", { judge: "Hon. Someone Else" }, "ask");
    r.judgeAfterAsk = caseData.caseInfo.judge;
    r.summary = ex[0].description;
    return r;
  });
  expect(out.placeholder).toMatchObject({ ok: true, changed: "description and summary", description: "Receipt for straw bales" });
  expect(out.summary).toBe("A feed store receipt.");
  expect(out.kept.error).toContain("it was kept");
  expect(out.keptText).toBe("My own words for this one");
  expect(out.replaced).toMatchObject({ ok: true, description: "Something else" });
  expect(out.missing.error).toContain('No document "Exhibit 999"');
  expect(out.ask.error).toBeTruthy();                       // Ask mode changes nothing
  expect(out.afterAsk).toBe("Receipt for straw bales");
  expect(out.listed.title).toBe("Receipt for straw bales");  // the person's words are the title in the list
  expect(out.listed.description).toBeUndefined();            // and aren't said twice
  expect(out.details.changed).toEqual({ judge: "Hon. Alex Smith", caseNumber: "26-CV-0101" });
  expect(out.judge).toBe("Hon. Alex Smith");
  expect(out.same.unchanged).toBe(true);
  expect(out.none.error).toContain("Give at least one of");
  expect(out.askDetails.error).toBeTruthy();
  expect(out.judgeAfterAsk).toBe("Hon. Alex Smith");
});
