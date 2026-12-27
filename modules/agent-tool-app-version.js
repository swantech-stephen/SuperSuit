// Agent tool for the version tag (#1484): which version of SuperSuit is running, whether there is a newer one, and
// updating in place, with the same functions as the tag's window
(function () {
  AgentTools.register({
    name: "app_version",
    description: "SuperSuit itself, not the case: which version and commit is running, whether this page or the server is older than the code on the computer, and whether the repository has a newer version. check: true looks for newer commits. update: true installs the update: it downloads newer commits when there are any, restarts the server if it has to and reloads this page, with everyone still signed in.",
    parameters: { type: "object", properties: {
      check: { type: "boolean", description: "Look for a newer version in the repository" },
      update: { type: "boolean", description: "Update, restart if needed and reload the page" } } },
    edits: false,
    subagents: false,
    guide: "app_version says which version of SuperSuit is running and can update it in place (update: true).",
    run: async (args, ctx) => {
      let info = await checkVersionTag();
      if (!info) return ctx.fail("This copy of SuperSuit has no server to ask (the demo), so there is no version to check.");
      if (args && (args.check || args.update) && !info.mayUpdate) return ctx.fail(info.desktop ? "The desktop app updates itself: File → Check for updates." : "Updating is done on the computer SuperSuit runs on, or by an administrator.");
      if (args && args.check) {
        try { info = { ...(await (await fetch("/api/version/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).json()), mayUpdate: info.mayUpdate }; } catch (err) { return ctx.fail(err.message); }
        versionState.info = info; renderVersionTag();
      }
      const state = AppVersion.state(info, versionState.loaded);
      const view = { version: info.version, commit: info.commit, branch: info.branch, state, says: AppVersion.WORDS[state], newerCommits: info.behind, incoming: (info.incoming || []).slice(0, 8), canRestartItself: !!info.supervised, ...(info.error ? { note: info.error } : {}) };
      if (!(args && args.update)) return { result: view };
      // The page reloads at the end, so the answer goes back first
      setTimeout(() => updateApp({ pull: info.behind > 0 }), 1500);
      return { result: { ...view, updating: true, note: "The update is starting. The page reloads by itself when the new version is running; the case is saved first." }, step: { text: "Updating SuperSuit" } };
    }
  });
})();
