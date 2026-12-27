// Agent tool for pinned sources (#1472): which page an amount or date in a window came from, as the chip beside
// the box does
(function () {
  AgentTools.register({
    name: "pin_source",
    description: "The page a typed amount or date came from. In any window (a refund, a deposit, a loan, a claim), an amount or date box can be pinned to the page of a document that proves it (Fare paid is from Exhibit 3, Pg 1). With no arguments, lists every pin. With field and document, pins that page as the source; with field and unpin, takes the pin away. Use it when the person asks where a number came from, to show the proof for an amount, or to attach a receipt, statement or letter page to a figure.",
    parameters: { type: "object", properties: {
      field: { type: "string", description: "The window's title and the box's label, like \"Airline refund: Fare paid\"" },
      document: { type: "string", description: "The document's ref from list_documents, like \"Exhibit 3\"" },
      page: { type: "integer", description: "The page number in that document" },
      unpin: { type: "boolean" } } },
    edits: true,
    guide: "pin_source lists or sets the document page an amount or date typed in a window came from.",
    run: async (args, ctx) => {
      const field = String(args && args.field || "").trim();
      if (!field || (!args.document && !args.unpin)) {
        const pins = FieldSources.list(caseData);
        const one = field ? pins.filter(p => p.field.toLowerCase() === field.toLowerCase()) : pins;
        return { result: { pins: one, ...(one.length ? {} : { note: field ? "No page is pinned for that box." : "No amount or date has a page pinned yet. A person pins one with the chip beside the box." }) } };
      }
      const claim = ctx.claimEdit();
      if (claim) return ctx.fail(claim);
      if (args.unpin) {
        if (!FieldSources.remove(caseData, field)) return ctx.fail(`No page is pinned for ${field}.`);
        saveCaseState(); drawFieldSourceChips();
        return { result: { unpinned: field }, step: { text: `Unpinned the source for ${field}` } };
      }
      const out = FieldSources.set(caseData, field, { ref: args.document, page: args.page }, DocBrowser.list(caseData));
      if (out.error) return ctx.fail(out.error);
      saveCaseState(); drawFieldSourceChips();
      return { result: { field, source: FieldSources.cite(out.pin) }, step: { text: `Pinned ${field} to ${FieldSources.cite(out.pin)}` } };
    }
  });
})();
