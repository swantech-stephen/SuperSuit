// What changed (#1487): reads CHANGELOG.md into entries and says which ones a page hasn't shown yet, so that after
// an update the person learns what is new. An entry is one bullet ("- **Title.** words"); its key is its title,
// which stays the same when "Unreleased" becomes a version number. Pure: shared with Node (the server and tests).
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.WhatsNew = factory();
})(typeof self !== "undefined" ? self : this, function () {
  const MAX = 80;

  /** CHANGELOG.md → [{ key, title, text, section, version }], newest first as written */
  function parse(markdown, max = MAX) {
    const out = [];
    let version = "", section = "";
    for (const line of String(markdown || "").split(/\r?\n/)) {
      let m;
      if ((m = line.match(/^##\s+v?(.+?)\s*$/)) && !line.startsWith("###")) { version = m[1]; section = ""; continue; }
      if ((m = line.match(/^###\s+(.+?)\s*$/))) { section = m[1]; continue; }
      if (!version || !(m = line.match(/^- \*\*(.+?)\*\*\s*(.*)$/))) continue;
      const title = m[1].replace(/[.:]\s*$/, "").trim();
      const text = m[2].replace(/\*\*(.+?)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").trim();
      if (!title) continue;
      out.push({ key: title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 80), title, text, section, version });
      if (out.length >= max) break;
    }
    return out;
  }

  /** The entries whose keys aren't in seen */
  function fresh(entries, seen) {
    const had = new Set(seen || []);
    return (entries || []).filter(e => !had.has(e.key));
  }

  /**
   * What a page does when it opens. before: what it kept last time ({ commit, version, seen: [keys] }) or null.
   * → { show: entries to tell the person about, keep: what to remember now }
   * Nothing is shown the first time (everything would be "new"), nor when the version and commit are the same.
   */
  function onOpen(entries, info, before) {
    const keys = (entries || []).map(e => e.key);
    const now = { commit: (info && info.commit) || "", version: (info && info.version) || "" };
    if (!before || !Array.isArray(before.seen)) return { show: [], keep: { ...now, seen: keys } };
    const same = before.commit === now.commit && before.version === now.version;
    if (same) return { show: [], keep: { ...now, seen: before.seen } };   // an entry written since isn't "an update" until the code is
    const show = fresh(entries, before.seen);
    return { show, keep: { ...now, seen: [...new Set([...keys, ...before.seen])].slice(0, 400) } };
  }

  /** The newest few, for someone who asks without an update having happened */
  const latest = (entries, n = 8) => (entries || []).slice(0, n);

  return { MAX, parse, fresh, onOpen, latest };
});
