// Agent tool: equipment and property records (#1071). Calls the same functions as the Equipment dialog.
(function () {
  // The item meant: by its id, or by its name when no id was given ("the utility tractor"). → { id } or { error }
  function which(args) {
    const items = Equipment.list(caseData);
    if (args.id && items.some(i => i.id === args.id)) return { id: args.id };
    const want = String(args.id || args.name || "").toLowerCase().replace(/^the\s+/, "").trim();
    const names = items.map(i => i.name).join(", ");
    if (!want) return { error: `Say which one, by id or name. ${names ? `There ${items.length === 1 ? "is" : "are"}: ${names}.` : "Nothing is in the inventory yet."}` };
    const hits = items.filter(i => i.name.toLowerCase() === want);
    const near = hits.length ? hits : items.filter(i => i.name.toLowerCase().includes(want) || want.includes(i.name.toLowerCase()));
    if (near.length === 1) return { id: near[0].id };
    return { error: near.length ? `More than one matches "${want}": ${near.map(i => `${i.name} [id ${i.id}]`).join(", ")}. Give the id.` : `No equipment called "${want}". ${names ? `There ${items.length === 1 ? "is" : "are"}: ${names}.` : "Nothing is in the inventory yet."} Use list.` };
  }
  const WHAT = ["service", "repair", "inspection", "note"];

  AgentTools.register({
    name: "equipment",
    description: "Equipment and property owned (tractors, trucks, tools, buildings): list the inventory, add something with make, model, serial, purchase date, price, seller, warranty end and service interval, log a service, repair or inspection, or mark it sold or gone.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "add", "log", "gone"] },
        id: { type: "string", description: "Item id from list, for log and gone (or give its name)" },
        name: { type: "string" }, kind: { type: "string", enum: ["machinery", "vehicle", "tool", "building", "other"] },
        make: { type: "string" }, model: { type: "string" }, serial: { type: "string" },
        bought: { type: "string", description: "YYYY-MM-DD" }, price: { type: "string", description: "Dollars" }, from: { type: "string", description: "Who sold it" },
        warrantyEnds: { type: "string", description: "YYYY-MM-DD" }, serviceEvery: { type: "number", description: "Months between services, 0 for none" },
        date: { type: "string", description: "YYYY-MM-DD, for log and gone" }, what: { type: "string", enum: ["service", "repair", "inspection", "note"] },
        text: { type: "string", description: "What was done, for log" }, cost: { type: "string", description: "Dollars, for log" }, hours: { type: "string", description: "Hours or miles, for log" },
        notes: { type: "string" }
      },
      required: ["action"]
    },
    edits: true,
    guide: "equipment keeps the inventory of things owned with their service log; warranty ends and service due show in deadlines.",
    run: async (args, ctx) => {
      const action = args.action || "list";
      if (action === "list") return { result: { inventory: Equipment.summary(caseData) }, step: { text: `Read ${Equipment.list(caseData).length} equipment records` } };
      const claim = ctx.claimEdit();
      if (claim) return ctx.fail(claim);
      if (action === "add") {
        const res = addEquipment(args);
        return res.error ? ctx.fail(res.error) : { result: { id: res.item.id }, step: { text: `Added ${res.item.name}` } };
      }
      if (action === "log") {
        const item = which(args);
        if (item.error) return ctx.fail(item.error);
        // "what" given as the work done ("250-hour service") is the text; the kind is read from its words
        const entry = { ...args };
        if (entry.what && !WHAT.includes(entry.what)) {
          if (!entry.text) entry.text = String(entry.what);
          entry.what = WHAT.find(w => new RegExp(`\\b${w}`, "i").test(String(args.what))) || "service";
        }
        const res = logEquipment(item.id, entry);
        return res.error ? ctx.fail(res.error) : { result: { id: res.entry.id, logged: `${res.entry.what} on ${res.entry.date}` }, step: { text: `Logged ${res.entry.what} on ${res.entry.date}` } };
      }
      if (action === "gone") {
        const item = which(args);
        if (item.error) return ctx.fail(item.error);
        const res = markEquipmentGone(item.id, args.date);
        return res.error ? ctx.fail(res.error) : { result: { id: res.item.id, gone: res.item.gone }, step: { text: `Marked ${res.item.name} sold or gone` } };
      }
      return ctx.fail("Unknown action.");
    }
  });
})();
