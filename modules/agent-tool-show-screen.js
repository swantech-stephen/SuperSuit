// Agent tool: show it on the screen (#1496). Opens a page of a document, one of the app's windows or a workspace
// tab for the person, with the same functions the page chip, the menus and Ctrl+K use. It changes nothing in the
// matter, so it is offered in Ask mode and through the Claude Code link too.
(function () {
  AgentTools.register({
    name: "show_on_screen",
    description: "Show the person something on their screen in SuperSuit: open a page of a document (page: \"Exhibit 3, Pg 2\"), open one of the app's windows by name the way Ctrl+K does (window: \"Deadlines\", \"Security deposit\", \"Damages\", \"Case board\"), or go to a workspace tab (tab: \"Chronology\"). Use it to point at the page that proves something or to bring up the tool the person should use next. find lists the windows that match some words; no arguments lists every window. It opens, it never changes the case, and it can't open what replaces or sends the matter (demos, another case, import, export, undo).",
    parameters: { type: "object", properties: {
      page: { type: "string", description: "A document's page, as cited: \"Exhibit 3, Pg 2\", \"Answer, Pg 1\"" },
      window: { type: "string", description: "The window's name as its menu or Ctrl+K shows it" },
      tab: { type: "string", description: "A workspace tab: Overview, Chronology, Claims & relief, Discovery, Court & clerk, All" },
      find: { type: "string", description: "Words to list matching windows for, without opening anything" } } },
    edits: false,
    subagents: false,
    guide: "show_on_screen opens a document's page, a window or a tab for the person to look at; it changes nothing.",
    run: async (args, ctx) => {
      const a = args || {};
      const commands = commandPaletteCommands();
      if (a.page) {
        const target = ExhibitRef.resolve(caseData, String(a.page));
        if (!target) return ctx.fail(`No page here is cited as "${a.page}". list_documents gives each document's name and page count.`);
        openPageViewer(target.kind, target.index, target.page || 0);
        return { result: { showing: String(a.page) }, step: { text: `Opened ${a.page} on the screen` } };
      }
      if (a.tab) {
        const want = String(a.tab).toLowerCase().trim();
        const tab = workspaceTabList().find(t => t.label.toLowerCase() === want || t.id === want);
        if (!tab) return ctx.fail(`The tabs are: ${workspaceTabList().map(t => t.label).join(", ")}.`);
        setWorkspaceTab(tab.id);
        return { result: { showing: `${tab.label} tab` }, step: { text: `Went to the ${tab.label} tab` } };
      }
      if (a.window) {
        const out = ShowScreen.pick(commands, a.window);
        if (out.error) return ctx.fail(out.error);
        if (out.choices) return { result: { opened: false, note: "More than one window matches. Name one of these.", choices: out.choices } };
        const c = out.command, name = ShowScreen.plain(c.label);
        // Not awaited: a window stays open until the person closes it
        setTimeout(() => { try { c.run(); } catch (err) { notify(err.message, "error"); } }, 0);
        if (ShowScreen.off(c)) return { result: { opened: false, window: name, note: `${name} is in a pack that is off for this matter. The person has been asked whether to turn it on.` }, step: { text: `Offered to turn on the pack for ${name}` } };
        return { result: { showing: name, under: c.group }, step: { text: `Opened ${name} on the screen` } };
      }
      const list = ShowScreen.listing(commands, a.find);
      return { result: { ...list, tabs: workspaceTabList().map(t => t.label), ...(list.count ? {} : { note: "No window matches those words." }) } };
    }
  });
})();
