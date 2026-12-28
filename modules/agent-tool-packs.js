// Agent tool for Packs: says which sets of tools are on for this matter and turns one on or off, as the switches
// in Case → More → Packs do
(function () {
  AgentTools.register({
    name: "manage_packs",
    description: "Packs are sets of tools that are off until a matter needs them (everyday disputes such as a security deposit or a debt collector, discovery, court procedure, motions, trial, after judgment, business records, farm records). With no arguments, lists the packs and which are on. turn_on or turn_off switches one for this matter, when the user asks or a tool they need is in a pack that is off.",
    parameters: { type: "object", properties: {
      turn_on: { type: "string", enum: Packs.PACKS.map(p => p.id) },
      turn_off: { type: "string", enum: Packs.PACKS.map(p => p.id) },
      follow_stage: { type: "boolean", description: "Lawsuits: true keeps the Trial and After judgment tools hidden until there is a trial date, a judgment or a verdict; false shows them from the start." } } },
    edits: true,
    guide: "manage_packs lists the packs of tools and turns one on for this matter; a tool you can't find may be in a pack that is off.",
    run: async (args, ctx) => {
      const want = args && (args.turn_on || args.turn_off);
      if (args && typeof args.follow_stage === "boolean" && !want) {
        const blocked = ctx.claimEdit();
        if (blocked) return ctx.fail(blocked);
        setPacksFollowStage(args.follow_stage);
        return { result: { ok: true, followsStage: args.follow_stage, packs: Packs.list(caseData).map(p => ({ id: p.id, name: p.label, on: p.on })) },
          step: { text: args.follow_stage ? "Trial and After judgment tools stay hidden until the case gets there" : "Trial and After judgment tools show from the start" } };
      }
      if (!want) return { result: { followsStage: Packs.followsStage(caseData), packs: Packs.list(caseData).map(p => ({ id: p.id, name: p.label, on: p.on, about: p.detail, ...(p.waiting ? { waiting: "comes on when the case gets there" } : {}) })) } };
      const claim = ctx.claimEdit();
      if (claim) return ctx.fail(claim);
      const on = !!args.turn_on;
      const out = setPack(want, on);
      if (out.error) return ctx.fail(out.error);
      const pack = Packs.find(want);
      return { result: { ok: true, pack: pack.label, on, note: on ? "Its tools are offered from the next message on (find_tools finds them)." : "Its buttons and tools are hidden; what they saved stays in the matter." },
        step: { text: `Turned ${on ? "on" : "off"} the ${pack.label} pack` } };
    }
  });
})();
