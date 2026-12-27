// Agent tool for the inbox folder (#1481): what a scanner or a download left in the folder on this computer, and
// adding it, with the same function as the Documents panel's "Add them"
(function () {
  AgentTools.register({
    name: "check_inbox_folder",
    description: "The inbox folder: a folder on this computer (a scanner's output, downloads, saved PDFs) whose new files wait to be added to the documents. With no fields, lists the new files, the ones still being written and the ones left out with why. add: true adds the new files as documents (the same upload as dropping them) and moves them to the folder's Added folder.",
    parameters: { type: "object", properties: {
      add: { type: "boolean", description: "Add the new files to the documents" } } },
    edits: true,
    guide: "check_inbox_folder lists the new scans and downloads waiting in the computer's inbox folder; add: true adds them.",
    run: async (args, ctx) => {
      const info = await checkInboxFolderQuiet();
      if (!info || !info.allowed) return ctx.fail("The inbox folder works only on the computer SuperSuit runs on.");
      if (!info.on) return { result: { on: false, note: "No inbox folder is set up. A person turns it on under the drop zone in the Documents panel (Set up an inbox folder)." } };
      const view = { folder: info.path, new: (info.files || []).map(f => f.name), waiting: info.waiting || [], leftOut: info.skipped || [] };
      if (!(args && args.add)) return { result: view };
      const claim = ctx.claimEdit();
      if (claim) return ctx.fail(claim);
      if (!view.new.length) return { result: { ...view, note: "Nothing new to add." } };
      const out = await addInboxFolderFiles();
      return { result: { added: out.added, couldNotRead: out.left }, step: { text: `Added ${out.added.length} file${out.added.length === 1 ? "" : "s"} from the inbox folder` } };
    }
  });
})();
