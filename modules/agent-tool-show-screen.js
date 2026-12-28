// Agent tool: show it on the screen (#1496). Opens a page of a document, one of the app's windows or a workspace
// tab for the person, with the same functions the page chip, the menus and Ctrl+K use. It changes nothing in the
// matter, so it is offered in Ask mode and through the Claude Code link too.
/** The windows the assistant opened earlier are closed before it opens another, so the person isn't left with a pile
 *  (and what it suggested isn't buried). One the person has typed in, or with suggestions waiting, stays.
 *  → { closed: [titles], kept: [titles] } */
window.tidyAssistantWindows = function tidyAssistantWindows() {
  const title = d => String((d.querySelector(".app-dialog-title") || {}).textContent || "").replace(/\s+/g, " ").trim();
  const closed = [], kept = [];
  [...document.querySelectorAll('dialog.app-dialog[open][data-shown-by="assistant"]')].reverse().forEach(d => {
    if (d.dataset.touched || d.querySelector(".bx-sug")) { kept.push(title(d)); return; }
    closed.push(title(d));
    d.close();
  });
  return { closed, kept };
};

/** The window that opens in the next moment is the assistant's (open-dialog.js asks claimAssistantWindow) */
window.markAssistantWindow = function markAssistantWindow() {
  window.assistantOpensUntil = Date.now() + 3000;
};

/** Called by openDialog as a window opens: marks it the assistant's if it asked for one, and notes when the person
 *  types in it */
window.claimAssistantWindow = function claimAssistantWindow(dialog) {
  if (!window.assistantOpensUntil || Date.now() > window.assistantOpensUntil) return;
  window.assistantOpensUntil = 0;
  dialog.dataset.shownBy = "assistant";
  const touched = () => { dialog.dataset.touched = "1"; };
  dialog.addEventListener("input", touched, { once: true });
  dialog.addEventListener("change", touched, { once: true });
};

(function () {
  // What became of the windows the assistant opened before this one
  const tidyNote = t => ({
    ...(t.closed.length ? { closed: t.closed } : {}),
    ...(t.kept.length ? { stillOpenBehind: t.kept, note: "Left open behind this one: the person typed in it, or your suggestions are waiting there." } : {})
  });
  AgentTools.register({
    name: "show_on_screen",
    description: "Show the person something on their screen in SuperSuit: open a page of a document (page: \"Exhibit 3, Pg 2\"), open one of the app's windows by name the way Ctrl+K does (window: \"Deadlines\", \"Security deposit\", \"Damages\", \"Case board\"), go to a workspace tab (tab: \"Chronology\"), or press the button of a step from whats_next when it only opens something (step: 1). Use it to point at the page that proves something or to bring up the tool the person should use next. find lists the windows that match some words; no arguments lists every window. It opens, it never changes the case, and it can't open what replaces or sends the matter (demos, another case, import, export, undo).",
    parameters: { type: "object", properties: {
      page: { type: "string", description: "A document's page, as cited: \"Exhibit 3, Pg 2\", \"Answer, Pg 1\"" },
      window: { type: "string", description: "The window's name as its menu or Ctrl+K shows it" },
      tab: { type: "string", description: "A workspace tab: Overview, Chronology, Claims & relief, Discovery, Court & clerk, All" },
      step: { type: "integer", description: "A step's rank from whats_next: presses that step's button when it only opens a window or a tab" },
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
        // Only a page that is there: the viewer would open another one, and the answer would say otherwise
        const src = pageViewerSource(target.kind, target.index);
        const count = src && src.pages ? src.pages.length : 0;
        if (!count) return ctx.fail(`"${a.page}" has no pages to show.`);
        // The number asked for, when the words end in one ("Pg 7", "page 7"): a page past the end resolves to the document alone
        const asked = /(?:pg|page|p)\.?\s*(\d+)\s*$/i.exec(String(a.page));
        const index = target.page != null ? target.page : (asked ? Number(asked[1]) - 1 : 0);
        if (index < 0 || index >= count) return ctx.fail(`That document has ${count} page${count === 1 ? "" : "s"}; "${a.page}" isn't one of them.`);
        // One page viewer at a time: the one already open gives way to the page asked for
        const old = document.querySelector("dialog.page-viewer");
        if (old) {
          old.close();   // its "close" event takes the viewer away a moment later
          for (let i = 0; i < 20 && document.querySelector("dialog.page-viewer"); i++) await new Promise(r => setTimeout(r, 10));
        }
        openPageViewer(target.kind, target.index, index);
        const shown = ((document.querySelector("dialog.page-viewer .pv-label") || {}).textContent || "").replace(/\s+/g, " ").trim().replace(/ of \d+$/, "");
        if (!document.querySelector("dialog.page-viewer")) return ctx.fail(`Couldn't open "${a.page}" on the screen.`);
        return { result: { showing: shown || String(a.page) }, step: { text: `Opened ${shown || a.page} on the screen` } };
      }
      if (a.step) {
        const steps = currentNextSteps().steps;
        const s = steps[Number(a.step) - 1];
        if (!s) return ctx.fail(`whats_next has ${steps.length} step${steps.length === 1 ? "" : "s"}; ${a.step} isn't one of them.`);
        if (!s.action) return ctx.fail(`"${s.title}" has no button: it is something to do outside SuperSuit, or in the window it names.`);
        if (!ShowScreen.opens(s.action)) return ctx.fail(`The button for "${s.title}" (${s.action.label}) drafts or adds something, so it is the person's to press, or use the tool that drafts it.`);
        const tidied = tidyAssistantWindows();
        markAssistantWindow();
        setTimeout(() => { try { runGuideAction(s.action.fn, s.action.arg); } catch (err) { notify(err.message, "error"); } }, 0);
        return { result: { showing: s.action.label, for: s.title, ...tidyNote(tidied) }, step: { text: `Opened ${s.action.label} on the screen` } };
      }
      if (a.tab) {
        const want = String(a.tab).toLowerCase().trim();
        // by its name, its id, or what people call it ("timeline" is the Chronology)
        const ALSO = { timeline: "chronology", facts: "chronology", claims: "claims", counts: "claims", court: "court", clerk: "court", docket: "court", everything: "all" };
        const tab = workspaceTabList().find(t => t.label.toLowerCase() === want || t.id === want) || workspaceTabList().find(t => t.id === ALSO[want]);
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
        const tidied = ShowScreen.off(c) ? { closed: [], kept: [] } : tidyAssistantWindows();
        if (!ShowScreen.off(c)) markAssistantWindow();
        setTimeout(() => { try { c.run(); } catch (err) { notify(err.message, "error"); } }, 0);
        if (ShowScreen.off(c)) return { result: { opened: false, window: name, note: `${name} is in a pack that is off for this matter. The person has been asked whether to turn it on.` }, step: { text: `Offered to turn on the pack for ${name}` } };
        return { result: { showing: name, under: c.group, ...tidyNote(tidied) }, step: { text: `Opened ${name} on the screen` } };
      }
      const list = ShowScreen.listing(commands, a.find);
      return { result: { ...list, tabs: workspaceTabList().map(t => t.label), ...(list.count ? {} : { note: "No window matches those words." }) } };
    }
  });

  // What the person has in front of them, so "this page" and "what I have open" mean something to an assistant
  // that isn't looking at the screen (Claude through the plugin). Reads the screen; reads nothing new of the case.
  AgentTools.register({
    name: "look_at_screen",
    description: "What the person has on their screen in SuperSuit right now: the workspace tab, the windows open (the top one last), the document page open in the page viewer (\"Exhibit 3, Pg 2\"), the boxes of the window on top with what is typed in each (and the page an amount is pinned to), the text they have selected, and the box they are typing in. Use it when they say \"this page\", \"this window\", \"what I have open\" or \"what I selected\", then read the page with read_pages. It reads the screen only and changes nothing.",
    parameters: { type: "object", properties: {} },
    edits: false,
    subagents: false,
    guide: "look_at_screen says which tab, windows and document page the person has open and what they selected.",
    run: async () => {
      const text = el => String((el && el.textContent) || "").replace(/\s+/g, " ").trim();
      const tab = workspaceTabList().find(t => t.id === currentWorkspaceTab());
      const open = [...document.querySelectorAll("dialog[open]")];
      const viewer = open.find(d => d.classList.contains("page-viewer"));
      const pleading = document.getElementById("pleadingModal");
      const draft = pleading && pleading.open && window.activeDraftId ? String(((caseData.drafts || []).find(d => d.id === activeDraftId) || {}).title || "") : "";
      const windows = open.filter(d => d !== viewer && d !== pleading).map(d => text(d.querySelector(".app-dialog-title, h2, h3")).slice(0, 120)).filter(Boolean);
      const page = viewer ? text(viewer.querySelector(".pv-label")).replace(/ of \d+$/, "") : "";
      const selected = String(window.getSelection ? window.getSelection() : "").replace(/\s+/g, " ").trim().slice(0, 600);
      const at = document.activeElement;
      const box = at && /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName) && at.type !== "password" ? testifyFieldLabel(at) : "";
      // The boxes of the window on top, with what is in each: what an assistant needs to help fill the window in
      const top = topAppWindow();
      const raw = top && top !== pleading ? screenBoxes(top) : null;
      const filled = raw ? ShowScreen.boxes(raw) : null;
      // What the person typed for the same label in another window (#1513): suggest that, not a new spelling
      if (filled) {
        const title = text(top.querySelector(".app-dialog-title"));
        BoxMemory.recall(caseData, raw, { window: title, names: ShowScreen.boxNames(raw) }).forEach(r => {
          const b = filled.boxes.find(x => x.label === r.box);
          if (b) b.typedBefore = `${r.value} (${r.why})`;
        });
      }
      const waiting = top ? top.querySelectorAll(".bx-sug").length : 0;
      return { result: {
        matter: text((document.getElementById("matterTitle") || {}).firstChild) || (caseData.caseInfo && caseData.caseInfo.caseTitle) || "",
        tab: tab ? tab.label : "",
        ...(windows.length ? { windows } : {}),
        ...(page ? { page, ...(text(viewer.querySelector(".pv-source")) ? { file: text(viewer.querySelector(".pv-source")) } : {}) } : {}),
        ...(draft ? { draft } : {}),
        ...(selected ? { selected } : {}),
        ...(box ? { typingIn: box } : {}),
        ...(filled && filled.boxes.length ? { topWindow: windows[windows.length - 1] || "", ...filled } : {}),
        ...(waiting ? { suggestionsWaiting: waiting } : {}),
        ...(windows.length || page || draft ? {} : { note: "No window or page is open: the person is looking at the workspace." }) } };
    }
  });
})();
