// Agent tool for pinned sources (#1472): which page an amount or date in a window came from, as the chip beside
// the box does
(function () {
  AgentTools.register({
    name: "pin_source",
    description: "The page a typed amount or date came from. In any window (a refund, a deposit, a loan, a claim), an amount or date box can be pinned to the page of a document that proves it (Fare paid is from Exhibit 3, Pg 1). The window has to be open (show_on_screen opens it): a pin is made for a box or a list row that is on the screen, and with no arguments the tool also says which can be pinned now. With no arguments, lists every pin. With field and document, pins that page as the source; with field and unpin, takes the pin away. Use it when the person asks where a number came from, to show the proof for an amount, or to attach a receipt, statement or letter page to a figure.",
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
        return { result: { pins: one, ...(!field && fieldSourcesOnScreen().length ? { canPinNow: fieldSourcesOnScreen().slice(0, 30).map(f => f.name ? FieldSources.plain(f.field, f) : f.field) } : {}), ...(one.length ? {} : { note: field ? "No page is pinned for that box." : "No amount or date has a page pinned yet. A person pins one with the chip beside the box." }) } };
      }
      const claim = ctx.claimEdit();
      if (claim) return ctx.fail(claim);
      if (args.unpin) {
        if (!FieldSources.remove(caseData, field)) return ctx.fail(`No page is pinned for ${field}.`);
        saveCaseState(); drawFieldSourceChips();
        return { result: { unpinned: field }, step: { text: `Unpinned the source for ${field}` } };
      }
      // A pin shows only beside a box or a row that exists: one made for a name no window has would sit unseen.
      // So the field is one on the screen now (or one already pinned), matched without regard to capitals.
      const open = fieldSourcesOnScreen();
      // by its key, or as a person would say it, with or without the window's title: "Bag item: Suit"
      const said = f => FieldSources.plain(f.field, f).toLowerCase(), want = field.toLowerCase();
      const loose = open.filter(f => said(f) === want || said(f).endsWith(`: ${want}`));
      const known = open.find(f => f.field.toLowerCase() === want) || (loose.length === 1 ? loose[0] : null);
      const had = FieldSources.list(caseData).find(p => p.field.toLowerCase() === field.toLowerCase());
      if (!known && !had) return ctx.fail(open.length
        ? `No box or row in the open window is called "${field}". The ones that can be pinned there: ${open.slice(0, 30).map(f => f.name ? `${FieldSources.plain(f.field, f)}` : f.field).join("; ")}.`
        : `Open the window that has the amount or date first (show_on_screen with its name), then give the field as the window's title and the box's label, like "Airline refunds and delays: Fare paid".`);
      const key = known ? known.field : had.field;
      const out = FieldSources.set(caseData, key, { ref: args.document, page: args.page, value: known && known.value, name: known && known.name }, DocBrowser.list(caseData));
      if (out.error) return ctx.fail(out.error);
      saveCaseState(); drawFieldSourceChips();
      return { result: { field: key, source: FieldSources.cite(out.pin) }, step: { text: `Pinned ${FieldSources.plain(key, out.pin)} to ${FieldSources.cite(out.pin)}` } };
    }
  });
})();
