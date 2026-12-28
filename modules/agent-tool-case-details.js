// Agent tool for the Case details form (render-case-info.js): the same updateCaseInfoField each of its boxes
// calls. The agent could read these with get_case_overview but had no way to fill in a blank judge or fix a
// case number it found on a filing.
(function () {
  const FIELDS = {
    plaintiff: "Plaintiff", defendant: "Defendant", county: "County", caseNumber: "Case number", judge: "Judge",
    courtDistrict: "District or division", serveOnName: "Who to serve (name)", serveOnAddress: "Who to serve (address)",
    filerAddress: "Your address", filerPhone: "Your phone", filerEmail: "Your email"
  };

  AgentTools.register({
    name: "set_case_details",
    description: "Fills in or corrects the case details: the judge, case number, county, district or division, the parties' names as the caption has them, who to serve (opposing counsel's name and address) and the filer's own address, phone and email. Use it when a filing shows a detail the case has blank or wrong, or the user gives one.",
    parameters: { type: "object", properties: Object.fromEntries(Object.entries(FIELDS).map(([k, label]) => [k, { type: "string", description: label }])) },
    edits: true,
    guide: "set_case_details fills in or corrects the case details (judge, case number, county, parties, who to serve, the filer's contact). Set only what a filing in the case or the user says, and say where it came from.",
    run: async (args, ctx) => {
      const a = args || {};
      const info = caseData.caseInfo || {};
      const changes = Object.keys(FIELDS).filter(k => typeof a[k] === "string" && a[k].trim() !== String(info[k] || "").trim());
      if (!Object.keys(FIELDS).some(k => typeof a[k] === "string")) return ctx.fail(`Give at least one of: ${Object.keys(FIELDS).join(", ")}.`);
      if (!changes.length) return { result: { ok: true, unchanged: true }, step: { text: "The case details already say that" } };
      const blocked = ctx.claimEdit();
      if (blocked) return ctx.fail(blocked);
      changes.forEach(k => updateCaseInfoField(k, a[k].slice(0, 600)));
      if (typeof renderAll === "function") renderAll();
      return {
        result: { ok: true, changed: Object.fromEntries(changes.map(k => [k, caseData.caseInfo[k]])) },
        step: { text: `Set the ${changes.map(k => FIELDS[k].toLowerCase()).join(", ")}` }
      };
    }
  });
})();
