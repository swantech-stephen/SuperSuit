// Shared module: show it on the screen (#1496). Which of the app's commands (the menus and Ctrl+K) an assistant may
// open for the person, and which one a few words mean. Opening a window changes nothing in the matter; the commands
// that replace it, send it out or take a change back are the person's alone.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ShowScreen = factory();
})(typeof self !== "undefined" ? self : this, function () {
  const str = v => String(v == null ? "" : v).replace(/\s+/g, " ").trim();
  // Menu headings whose commands load another matter, a demo, a file, or the app's own settings
  const CLOSED_GROUPS = /^(file|backup|your cases|sample matters|demo cases\b.*|settings|working with others|reminders|export and print)$/i;
  const CLOSED_LABELS = /^(undo|start over\b.*|log ?out|install as an app)$/i;

  /** May an assistant open this command for the person? */
  function allowed(command) {
    if (!command || !str(command.label)) return false;
    return !CLOSED_GROUPS.test(str(command.group)) && !CLOSED_LABELS.test(str(command.label));
  }
  const words = text => str(text).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
  const plain = label => str(label).replace(/^(open|go to)\s+/i, "").replace(/[.…]+$/, "");

  /** The commands a few words mean, best first: [{ label, group, off }] (off: its pack is off for this matter) */
  function find(commands, query, limit = 8) {
    const q = words(query);
    if (!q.length) return [];
    const whole = q.join(" ");
    const scored = (commands || []).filter(allowed).map(c => {
      const label = words(plain(c.label)).join(" "), all = `${label} ${words(c.group).join(" ")} ${words(c.detail).join(" ")}`;
      if (!q.every(w => all.includes(w))) return null;
      const score = (label === whole ? 100 : 0) + (label.startsWith(whole) ? 20 : 0) + (label.includes(whole) ? 10 : 0) + q.filter(w => label.split(" ").includes(w)).length * 30 + q.filter(w => label.includes(w)).length - label.length / 200;
      return { c, score, named: q.every(w => label.split(" ").some(x => x === w || x.startsWith(w))) };
    }).filter(Boolean);
    // Windows named with the words come alone when there are any; one found only by its description is a fallback
    const named = scored.filter(x => x.named);
    return (named.length ? named : scored).sort((a, b) => b.score - a.score).slice(0, limit).map(x => x.c);
  }
  /** One command for the words, or the few it could be: { command } | { choices: [labels] } | { error } */
  function pick(commands, query) {
    const q = str(query);
    if (!q) return { error: "Which window? Give its name, like \"Deadlines\" or \"Security deposit\"." };
    const shut = (commands || []).find(c => !allowed(c) && words(plain(c.label)).join(" ") === words(q).join(" "));
    if (shut) return { error: `"${str(shut.label)}" is for the person to open: it replaces, sends or takes back the matter.` };
    const found = find(commands, q);
    if (!found.length) return { error: `No window here is called "${q}". Ask for the list with find.` };
    const exact = found.filter(c => words(plain(c.label)).join(" ") === words(q).join(" "));
    if (exact.length === 1 || found.length === 1) return { command: exact[0] || found[0] };
    return { choices: found.map(view) };
  }
  /** A next step's button only opens something (a window, a tab): an assistant may press it. One that drafts or
   *  adds is the person's, or a tool that changes the case. action: { label, fn, arg } */
  const opens = action => !!(action && /^(open[A-Z]\w*|setWorkspaceTab)$/.test(str(action.fn)));
  const off = c => / pack \(off\)$/i.test(str(c.group));
  const view = c => ({ window: plain(c.label), under: str(c.group), ...(off(c) ? { packOff: true } : {}) });
  /** What can be opened, by menu heading, for the tool's list: { groups: { heading: [labels] }, count } */
  function listing(commands, query) {
    const list = str(query) ? find(commands, query, 20) : (commands || []).filter(allowed);
    const groups = {};
    list.forEach(c => (groups[str(c.group) || "Tools"] = groups[str(c.group) || "Tools"] || []).push(plain(c.label)));
    return { count: list.length, ...(str(query) && list.length ? { best: list.slice(0, 5).map(c => plain(c.label)) } : {}), groups };
  }

  /** The boxes of the window on top, for an assistant helping fill it in: [{ label, value | empty, kind?, choices?, from? }].
   *  raw: [{ label, value, kind, choices, from, secret }] in screen order. A box with no label, a secret one and a
   *  second box with a label already listed are left out; a long value is cut; at most `limit` are given. */
  function boxes(raw, limit = 40) {
    const seen = new Set(), out = [];
    for (const b of raw || []) {
      const label = str(b && b.label).replace(/\s+/g, " ").replace(/[:*]+$/, "").trim().slice(0, 80);
      if (!label || (b && b.secret) || seen.has(label.toLowerCase())) continue;
      seen.add(label.toLowerCase());
      let value = str(b.value).replace(/\s+/g, " ").trim();
      if (/^[—–-]+$/.test(value)) value = "";   // a list still on its "—" has nothing chosen
      out.push({ label, ...(value ? { value: value.length > 200 ? `${value.slice(0, 200)}…` : value } : { empty: true }),
        ...(b.kind && b.kind !== "text" ? { kind: b.kind } : {}),
        ...(Array.isArray(b.choices) && b.choices.length ? { choices: b.choices.map(c => str(c).trim()).filter(Boolean).slice(0, 12) } : {}),
        ...(b.from ? { from: str(b.from) } : {}) });
    }
    const more = out.length - limit;
    return { boxes: out.slice(0, limit), ...(more > 0 ? { moreBoxes: more } : {}) };
  }

  return { allowed, find, pick, listing, plain, view, off, boxes, opens };
});
