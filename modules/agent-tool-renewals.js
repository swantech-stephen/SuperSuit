// Agent tool: renewals (#1071). The same dates the Dates and renewals dialog keeps: licenses, permits, leases,
// contracts, insurance, registrations and warranties.
AgentTools.register({
  name: "renewals",
  description: "Dates and renewals: list, add, mark renewed or remove licenses, permits, certifications, leases, contracts, insurance policies, registrations, warranties and tax dates, with how often they come back and any notice window before a lease or contract renews. They show in Deadlines.",
  parameters: {
    type: "object",
    properties: {
      add: { type: "object", description: "A date to add", properties: {
        title: { type: "string", description: "What it is, e.g. \"Food handler permit\" or \"Barn lease\"" },
        kind: { type: "string", enum: Renewals.KINDS.map(k => k.id) },
        due: { type: "string", description: "The date it's due, ends or renews, YYYY-MM-DD" },
        every: { type: "number", description: "Months until it comes back (12 = yearly, 0 = once). Leave out for the usual for its kind." },
        notice: { type: "number", description: "Days before the date that notice must be given (leases, contracts)" },
        who: { type: "string", description: "The agency, landlord or company" },
        number: { type: "string", description: "License, policy or account number" },
        notes: { type: "string" }
      }, required: ["title", "due"] },
      renewed: { type: "string", description: "The id or the name of one that was renewed or handled: a repeating one moves to its next date" },
      remove: { type: "string", description: "The id or the name of one to remove" }
    }
  },
  edits: true,
  subagents: true,
  guide: "renewals lists dates to keep current (licenses, permits, leases, contracts, insurance, warranties); add: {title, kind, due, every, notice}, renewed: id, remove: id.",
  run: async (args = {}, ctx) => {
    const changing = args.add || args.renewed || args.remove;
    if (changing) {
      const blocked = ctx.claimEdit();
      if (blocked) return ctx.fail(blocked);
    }
    const done = step => { saveCaseState(); window.renderDeadlines?.(); return step; };
    // The one meant: by its id, or by what it is called ("the truck registration") → { id } or { error }
    const which = given => {
      const items = Renewals.list(caseData), want = String(given || "").toLowerCase().replace(/^the\s+/, "").trim();
      if (items.some(i => i.id === given)) return { id: given };
      const exact = items.filter(i => i.title.toLowerCase() === want);
      const near = exact.length ? exact : items.filter(i => want && i.title.toLowerCase().includes(want));
      if (near.length === 1) return { id: near[0].id };
      const names = items.map(i => i.title).join(", ");
      return { error: near.length ? `More than one matches "${want}": ${near.map(i => `${i.title}, due ${i.due} [id ${i.id}]`).join("; ")}. Give the id.` : `No date called "${want}".${names ? ` There ${items.length === 1 ? "is" : "are"}: ${names}.` : " None are kept yet."}` };
    };
    if (args.add) {
      const res = Renewals.add(caseData, args.add);
      if (res.error) return ctx.fail(res.error);
      return { result: { added: res.item }, step: done(`Added ${res.item.title}, due ${res.item.due}`) };
    }
    if (args.renewed) {
      const it = which(args.renewed);
      if (it.error) return ctx.fail(it.error);
      const res = Renewals.markRenewed(caseData, it.id);
      if (res.error) return ctx.fail(res.error);
      return { result: { item: res.item }, step: done(res.item.done ? `Marked ${res.item.title} done` : `${res.item.title} renewed; next due ${res.item.due}`) };
    }
    if (args.remove) {
      const it = which(args.remove);
      if (it.error) return ctx.fail(it.error);
      const title = (Renewals.list(caseData).find(i => i.id === it.id) || {}).title || "a date";
      if (!Renewals.remove(caseData, it.id)) return ctx.fail("No date with that id.");
      return { result: { removed: it.id, title }, step: done(`Removed ${title}`) };
    }
    return { result: { items: Renewals.list(caseData), kinds: Renewals.KINDS.map(k => k.id) }, step: "Read the dates and renewals" };
  }
});
