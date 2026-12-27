// The problems log (#1486): what went wrong on the page and on the server, kept short and free of case text, for
// the person (the version tag's window) and for a linked AI app (supersuit_problems) checking that an update works.
// An entry is where it happened (page or server), what kind, the message and where in the code. Messages are
// trimmed, addresses lose their query, and nothing a person typed or a document said is kept: only what the code
// said about itself. Pure: shared with Node (the server and tests).
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Problems = factory();
})(typeof self !== "undefined" ? self : this, function () {
  const MAX = 50;
  const KINDS = ["error", "promise", "request", "crash"];
  const short = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);

  /** An address without its origin, query or fragment: "/api/case/save" */
  function pathOf(url) {
    const s = String(url || "");
    const m = s.match(/^[a-z]+:\/\/[^/]+(\/[^?#]*)?/i);
    return short((m ? m[1] || "/" : s.split(/[?#]/)[0]), 120);
  }

  /** Quoted text in a message is where a document's words or a person's typing could ride along: it goes */
  function scrub(message) {
    return short(message, 400).replace(/"[^"]{25,}"/g, '"…"').replace(/'[^']{25,}'/g, "'…'").replace(/\bhttps?:\/\/[^\s)]+/gi, u => pathOf(u)).slice(0, 300);
  }

  /** One entry, cleaned. Anything unknown is dropped. */
  function clean(entry, now = Date.now()) {
    const e = entry && typeof entry === "object" ? entry : {};
    const message = scrub(e.message);
    if (!message) return null;
    const at = Number(e.at);
    return {
      where: e.where === "server" ? "server" : "page",
      kind: KINDS.includes(e.kind) ? e.kind : "error",
      message,
      ...(e.source ? { source: `${pathOf(e.source)}${Number(e.line) > 0 ? `:${Number(e.line)}` : ""}` } : {}),
      ...(e.window ? { window: short(e.window, 60) } : {}),
      ...(e.commit ? { commit: short(e.commit, 12) } : {}),
      at: at > 0 && at <= now + 60000 ? at : now
    };
  }

  /** A list that keeps the newest MAX, and counts a repeat instead of adding it again */
  function createLog({ max = MAX } = {}) {
    let list = [];
    return {
      add(entry, now) {
        const e = clean(entry, now);
        if (!e) return null;
        const same = list.find(x => x.where === e.where && x.kind === e.kind && x.message === e.message && x.source === e.source);
        if (same) { same.times = (same.times || 1) + 1; same.at = e.at; if (e.commit) same.commit = e.commit; list = [...list.filter(x => x !== same), same]; return same; }
        list.push(e);
        if (list.length > max) list = list.slice(-max);
        return e;
      },
      list: () => list.slice().reverse(),
      clear() { list = []; }
    };
  }

  /** The ones since a time (the last update, say) */
  const since = (entries, at) => (entries || []).filter(e => e.at > (Number(at) || 0));

  /** One line each, newest first, for a person to copy or an AI app to read */
  function lines(entries, { now = Date.now() } = {}) {
    return (entries || []).map(e => {
      const mins = Math.max(0, Math.round((now - e.at) / 60000));
      const when = mins < 1 ? "just now" : mins < 60 ? `${mins} min ago` : mins < 1440 ? `${Math.round(mins / 60)} h ago` : `${Math.round(mins / 1440)} d ago`;
      return `[${e.where}] ${e.message}${e.source ? ` (${e.source})` : ""}${e.window ? ` in "${e.window}"` : ""}${e.times > 1 ? ` ×${e.times}` : ""}, ${when}${e.commit ? `, on ${e.commit}` : ""}`;
    });
  }

  function summary(entries, opts) {
    const n = (entries || []).length;
    if (!n) return "No problems recorded.";
    const page = entries.filter(e => e.where === "page").length;
    return `${n} problem${n === 1 ? "" : "s"} recorded (${page} on the page, ${n - page} on the server), newest first:\n${lines(entries, opts).join("\n")}`;
  }

  return { MAX, KINDS, pathOf, scrub, clean, createLog, since, lines, summary };
});
