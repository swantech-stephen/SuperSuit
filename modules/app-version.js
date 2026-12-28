// Shared Module: the version tag and update in place (#1484). Pure: what the tag says, whether the page or the
// server is older than the code on disk, and which changed files mean the server has to start again. Used by the
// server (app-update-server.js), the page (version-tag.js) and the tests.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.AppVersion = factory();
})(typeof self !== "undefined" ? self : this, function () {
  const RESTART_CODE = 75;   // the server's exit code that asks its supervisor to start it again

  /** "v1.2.0 · 54c9e71" */
  function label(info) {
    if (!info || !info.version) return "";
    return `v${info.version}${info.commit ? ` · ${info.commit}` : ""}`;
  }

  /**
   * Where the page stands: "reload" (the page's files are older than the ones on disk, or the server started again
   * since the page loaded), "restart" (the server is running older code than is on disk), "behind" (the repository
   * has newer commits), or "current". loaded: the info this page got when it opened.
   */
  function state(info, loaded) {
    if (!info) return "unknown";
    if (loaded && ((info.boot && loaded.boot && info.boot !== loaded.boot) || (info.assetsAt || 0) > (loaded.assetsAt || 0))) return "reload";
    if (info.serverStale) return "restart";
    if (info.behind > 0) return "behind";
    return "current";
  }

  /** The page should reload by itself: an update asked every open page to */
  function shouldReload(info, loaded) {
    return !!(info && loaded && (info.reloadAt || 0) > (loaded.reloadAt || 0));
  }

  const WORDS = {
    unknown: "",
    current: "Up to date with the code on this computer.",
    reload: "This page is older than the code on this computer. Reload it to get the new version.",
    restart: "The server is running older code than is on this computer. Restart it to load the new version.",
    behind: "There is a newer version to download."
  };
  const SHORT = { reload: "Reload", restart: "Restart", behind: "Update" };

  /** A changed file that the running server has loaded, so it must start again (the pages only need a reload) */
  function needsRestart(files) {
    return (files || []).some(f => /^(server\.js|start\.js|package(-lock)?\.json|modules\/|claude-code-plugin\/|plugins\/)/.test(String(f).replace(/\\/g, "/")));
  }

  /** What an update did, in a sentence or two, for the person and for an AI app */
  function summary(out) {
    if (!out) return "";
    if (out.error) return out.error;
    const parts = [];
    if (out.pulled) parts.push(out.pulled.commits ? `Downloaded ${out.pulled.commits} new commit${out.pulled.commits === 1 ? "" : "s"} (${out.pulled.from} to ${out.pulled.to}).` : "Already had the newest commits.");
    if (out.back) parts.push(`Went back to the version before the update (${out.back.to}). Update now returns to the newest.`);
    if (out.restarting) parts.push("The server is starting again with the new code; everyone stays signed in. Give it a few seconds.");
    else if (out.restartNeeded) parts.push(`The server has to be started again to load the new code: ${out.how}`);
    if (out.reload) parts.push("Open pages reload by themselves.");
    if (!parts.length) parts.push("Nothing needed doing.");
    return parts.join(" ");
  }

  return { RESTART_CODE, label, state, shouldReload, WORDS, SHORT, needsRestart, summary };
});
