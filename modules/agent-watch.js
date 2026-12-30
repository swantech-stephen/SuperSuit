// Shared module: what an assistant's call did. Pure logic for the Claude Code link's Recent calls and the
// agent view window: a light copy of the case before a call, what differs after it (which fact, request or
// exhibit, and each field before and after), the pages a call looks at, and a call's arguments and result as text.
// No DOM code: the workspace's side is open-agent-view.js, the window's is agent-view-screen.js.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.AgentWatch = factory();
})(typeof self !== "undefined" ? self : this, function () {
  const str = v => (v == null ? "" : String(v));
  // Left out of the copy: page images and text (large, and a call that changes them is told by the page count),
  // the chat, and what the app keeps for itself
  const HEAVY = new Set(["pages", "imageBase64", "image", "thumb", "thumbnail", "data", "ocrWords", "embedding", "vector"]);
  const SKIP_TOP = new Set(["chatMessages", "caseHistory", "agentRuns", "caseHash", "updatedAt", "lastModified", "savedAt"]);
  const MAX_CHANGES = 60;
  const MAX_FIELD = 600;

  // The lists a person knows by name, with the word for one item and where "Show" takes them (go-to-search-result.js)
  const AREAS = {
    timeline: { one: "Fact", area: "timeline" },
    interrogatories: { one: "Interrogatory", area: "interrogatories" },
    documentRequests: { one: "Request for production", area: "documentRequests" },
    counts: { one: "Count", area: "counts" },
    exhibits: { one: "Exhibit", area: "exhibits" },
    drafts: { one: "Draft", area: "drafts" },
    caseInfo: { one: "Case details", area: "caseInfo" }
  };

  const light = (key, value) => (HEAVY.has(key) ? (Array.isArray(value) ? `[${value.length}]` : undefined) : value);
  const pack = v => { try { return JSON.stringify(v, light); } catch { return ""; } };
  const idOf = (item, i) => (item && typeof item === "object" ? str(item.uid || item.id || item.key || "") : "") || `#${i}`;

  /** A light copy of the case to compare with later: each list item and each top-level value as text. */
  function snapshot(caseData) {
    const out = {};
    Object.keys(caseData || {}).forEach(key => {
      if (SKIP_TOP.has(key) || key.startsWith("_")) return;
      const v = caseData[key];
      if (Array.isArray(v)) out[key] = { list: v.map((item, i) => ({ id: idOf(item, i), json: pack(item) })) };
      else if (v && typeof v === "object") out[key] = { fields: Object.fromEntries(Object.keys(v).filter(k => !HEAVY.has(k)).map(k => [k, pack(v[k])])) };
      else out[key] = { value: pack(v) };
    });
    return out;
  }

  const clip = (s, n = MAX_FIELD) => { const t = str(s); return t.length > n ? `${t.slice(0, n)}…` : t; };
  // A field's value the way a person reads it: text as it is, anything else as JSON
  const show = json => {
    if (json === undefined || json === "") return "";
    let v; try { v = JSON.parse(json); } catch { return clip(json); }
    return clip(typeof v === "string" ? v : v == null ? "" : JSON.stringify(v));
  };
  const parse = json => { try { return JSON.parse(json); } catch { return null; } };
  const words = item => {
    const o = item && typeof item === "object" ? item : {};
    return clip(str(o.event || o.text || o.title || o.name || o.userDescription || o.description || o.id || (typeof item === "string" ? item : "")).replace(/\s+/g, " ").trim(), 110);
  };
  const labelOf = (key, index, item) => {
    const a = AREAS[key];
    const o = item && typeof item === "object" ? item : {};
    if (key === "exhibits" && o.id) return str(o.id);
    return `${a ? a.one : key} ${index + 1}`;
  };

  function fieldsOf(beforeJson, afterJson) {
    const b = parse(beforeJson), a = parse(afterJson);
    if (!b || !a || typeof b !== "object" || typeof a !== "object" || Array.isArray(b) || Array.isArray(a)) {
      return [{ name: "", before: show(beforeJson), after: show(afterJson) }];
    }
    const out = [];
    [...new Set([...Object.keys(b), ...Object.keys(a)])].forEach(name => {
      const x = JSON.stringify(b[name]), y = JSON.stringify(a[name]);
      if (x !== y) out.push({ name, before: show(x), after: show(y) });
    });
    return out;
  }

  /**
   * What differs between two snapshots, newest state last:
   * [{ key, area, index, what: "added" | "removed" | "changed", label, words, fields: [{ name, before, after }] }]
   * `index` is the item's place after the call (before it, for one removed). `more` on the array counts what was cut.
   */
  function diff(before, after) {
    const out = [];
    const b = before || {}, a = after || {};
    [...new Set([...Object.keys(b), ...Object.keys(a)])].forEach(key => {
      const x = b[key], y = a[key];
      const area = AREAS[key] ? AREAS[key].area : "";
      if ((x && x.list) || (y && y.list)) {
        const xs = (x && x.list) || [], ys = (y && y.list) || [];
        const was = new Map(xs.map((it, i) => [it.id, { ...it, i }]));
        const seen = new Set();
        ys.forEach((it, i) => {
          const old = was.get(it.id);
          seen.add(it.id);
          if (!old) out.push({ key, area, index: i, what: "added", label: labelOf(key, i, parse(it.json)), words: words(parse(it.json)), fields: [] });
          else if (old.json !== it.json) out.push({ key, area, index: i, what: "changed", label: labelOf(key, i, parse(it.json)), words: words(parse(it.json)), fields: fieldsOf(old.json, it.json) });
        });
        xs.forEach((it, i) => { if (!seen.has(it.id)) out.push({ key, area, index: i, what: "removed", label: labelOf(key, i, parse(it.json)), words: words(parse(it.json)), fields: [] }); });
        return;
      }
      if ((x && x.fields) || (y && y.fields)) {
        const xf = (x && x.fields) || {}, yf = (y && y.fields) || {};
        const fields = [];
        [...new Set([...Object.keys(xf), ...Object.keys(yf)])].forEach(name => { if (xf[name] !== yf[name]) fields.push({ name, before: show(xf[name]), after: show(yf[name]) }); });
        if (fields.length) out.push({ key, area, index: 0, what: x ? "changed" : "added", label: AREAS[key] ? AREAS[key].one : key, words: "", fields, field: fields[0].name });
        return;
      }
      const xv = x ? x.value : undefined, yv = y ? y.value : undefined;
      if (xv !== yv) out.push({ key, area, index: 0, what: x ? (y ? "changed" : "removed") : "added", label: key, words: "", fields: [{ name: "", before: show(xv), after: show(yv) }] });
    });
    const kept = out.slice(0, MAX_CHANGES);
    if (out.length > kept.length) kept.more = out.length - kept.length;
    return kept;
  }

  /** One line for a change: "Fact 35 changed: status, response". */
  function changeLine(c) {
    const names = (c.fields || []).map(f => f.name).filter(Boolean);
    return `${c.label} ${c.what}${names.length ? `: ${names.join(", ")}` : ""}`;
  }

  /**
   * The pages a call looks at, as citations ("Discovery 3, Pg 2"), read from its arguments: a page named outright,
   * or a document with page numbers or a range. At most `max`, in order.
   */
  function pagesOf(args, max = 6) {
    const a = args && typeof args === "object" ? args : {};
    const out = [];
    const add = c => { const t = str(c).trim(); if (t && !out.includes(t) && out.length < max) out.push(t); };
    const cited = v => /,\s*(?:pg|page)\.?\s*\d+/i.test(str(v));
    ["page", "source", "from", "about"].forEach(k => { if (typeof a[k] === "string" && cited(a[k])) add(a[k]); });
    const doc = str(a.document || a.exhibitId || a.exhibit || "").trim();
    if (doc && !cited(doc)) {
      const nums = Array.isArray(a.pages) ? a.pages.map(Number).filter(n => n > 0)
        : Number(a.page) > 0 ? [Number(a.page)]
        : Number(a.fromPage) > 0 ? Array.from({ length: Math.max(1, Math.min(max, (Number(a.toPage) || Number(a.fromPage)) - Number(a.fromPage) + 1)) }, (_, i) => Number(a.fromPage) + i)
        : [1];
      const name = /^\d+$/.test(doc) ? `Exhibit ${doc}` : doc;
      nums.forEach(n => add(`${name}, Pg ${n}`));
    } else if (doc) add(doc);
    (Array.isArray(a.responses) ? a.responses : []).forEach(r => { if (r && cited(r.page)) add(r.page); });
    return out;
  }

  /** A call's arguments or result as indented text, cut to `max` characters. */
  function asText(value, max = 6000) {
    if (value === undefined) return "";
    let t;
    try { t = typeof value === "string" ? value : JSON.stringify(value, null, 1); } catch { t = str(value); }
    return t.length > max ? `${t.slice(0, max)}\n… (${t.length - max} more characters)` : t;
  }

  /** The tool's name as words, and the few arguments that say what it is about: "read pages · Discovery 3 · pages 1, 2". */
  function headline(name, args) {
    const a = args && typeof args === "object" ? args : {};
    if (name === "working_note") return `Note: ${clip(a.note || a.text || a.message || "", 300)}`;
    const bits = [str(name).replace(/_/g, " ")];
    ["document", "exhibitId", "page", "window", "tab", "kind", "request", "query", "find"].forEach(k => { if (a[k] != null && typeof a[k] !== "object" && str(a[k])) bits.push(clip(a[k], 60)); });
    if (Array.isArray(a.pages) && a.pages.length) bits.push(`page${a.pages.length === 1 ? "" : "s"} ${a.pages.slice(0, 8).join(", ")}`);
    if (a.number != null && typeof a.number !== "object") bits.push(`No. ${a.number}`);
    if (Array.isArray(a.responses)) bits.push(`${a.responses.length} response${a.responses.length === 1 ? "" : "s"}`);
    return bits.join(" · ");
  }

  return { AREAS, snapshot, diff, changeLine, pagesOf, asText, headline };
});
