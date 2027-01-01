// Agent tool: the HUD (heads-up display). The same readings the strip on the screen shows (hud.js), and the same
// switch the HUD button flips. It reads; turning the strip on or off is a setting on this computer, not a change
// to the matter.
AgentTools.register({
  name: "heads_up",
  description: "The HUD (heads-up display), at a glance: whether the person is on the clock and the hours today and this week, the next date ahead and how many have passed, how much is waiting on them, notes written today, and the documents with readings to check. Use for 'where do things stand right now', 'am I clocked in', 'show the HUD', 'turn the heads-up display on or off'. show: true puts the strip on the screen, false takes it off.",
  parameters: { type: "object", properties: { show: { type: "boolean", description: "true shows the HUD strip on the screen, false hides it; leave out to only read" } } },
  edits: false,
  guide: "heads_up: the HUD's readings in one call (clock, next date, waiting, notes today, documents); show: true/false puts the strip on the screen or takes it off.",
  run: async (args, ctx) => {
    const shown = typeof (args && args.show) === "boolean" && !ctx.subagent ? toggleHud(args.show) : hudIsOn();
    const h = Hud.build(ctx.caseData);
    return { result: { shown, at: h.at, readings: h.gauges.map(g => ({ reading: g.label, value: g.value, detail: g.detail })) }, step: { text: "Read the HUD" } };
  }
});
