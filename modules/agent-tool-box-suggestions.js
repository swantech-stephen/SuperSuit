// Agent tool: suggest what goes in the open window's boxes (#1509). The person presses Use on each one they want;
// until then nothing is typed and nothing in the matter changes, so it is offered in Ask mode and through the
// Claude Code link too. The same boxes look_at_screen lists.
(function () {
  AgentTools.register({
    name: "suggest_for_boxes",
    description: "Suggest what goes in the boxes of the window the person has open (fill in this form, what goes here, help me fill this out): the suggestions wait at the top of the window, each with a Use button, and nothing is typed until the person presses it. " +
      "Give each as { box: the box's label from look_at_screen, value, from: the page it came from, like \"Exhibit 3, Pg 2\" }. A date is YYYY-MM-DD, an amount a number, a list one of its choices. " +
      "Suggest only what a document or the person's own words say, and give the page; leave a box alone when nothing says. clear: true takes the waiting suggestions away.",
    parameters: { type: "object", properties: {
      suggestions: { type: "array", description: "One per box", items: { type: "object", properties: {
        box: { type: "string", description: "The box's label, as look_at_screen gives it" },
        value: { type: "string", description: "What to put in it" },
        from: { type: "string", description: "The page that says so, like \"Exhibit 3, Pg 2\"" } }, required: ["box", "value"] } },
      clear: { type: "boolean", description: "Take away the suggestions waiting in the window" } } },
    edits: false,
    subagents: false,
    guide: "suggest_for_boxes puts suggested values at the top of the open window for the person to accept with Use; call look_at_screen first for the labels, and give the page each value came from.",
    run: async (args, ctx) => {
      const a = args || {};
      const top = topAppWindow();
      if (!top) return ctx.fail("No window is open. Open the one to fill in first (show_on_screen with its name), then look_at_screen for its boxes.");
      if (a.clear) { const n = clearBoxSuggestions(top); return { result: { cleared: n }, step: { text: `Took away ${n} suggestion${n === 1 ? "" : "s"}` } }; }
      if (!Array.isArray(a.suggestions) || !a.suggestions.length) {
        const boxes = ShowScreen.boxes(screenBoxes(top));
        return { result: { ...boxes, waiting: top.querySelectorAll(".bx-sug").length, note: "Give suggestions as [{ box, value, from }] for these boxes." } };
      }
      const out = offerBoxSuggestions(a.suggestions);
      if (out.error) return ctx.fail(out.error);
      const n = out.offered.length;
      return {
        result: { ...out, note: n ? "They wait at the top of the window. The person presses Use on each one they want; nothing is filled in until then." : "Nothing was offered." },
        step: n ? { text: `Suggested ${n} value${n === 1 ? "" : "s"} in ${out.window || "the open window"}` } : undefined
      };
    }
  });
})();
