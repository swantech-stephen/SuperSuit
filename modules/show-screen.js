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
   *  raw: [{ label, value, kind, choices, from, secret }] in screen order. A box with no label and a secret one
   *  are left out; a long value is cut; at most `limit` are given. */
  /** The name each box goes by, in screen order: its label, and "To (2)" for a second box with the same label
   *  (a window can have "To" for a person and "To" for the end of a range). "" for a box with no label. */
  function boxNames(raw) {
    const count = new Map();
    return (raw || []).map(b => {
      const label = str(b && b.label).replace(/\s+/g, " ").replace(/[:*]+$/, "").trim().slice(0, 80);
      if (!label) return "";
      const n = (count.get(label.toLowerCase()) || 0) + 1;
      count.set(label.toLowerCase(), n);
      return n === 1 ? label : `${label} (${n})`;
    });
  }

  function boxes(raw, limit = 40) {
    const out = [], names = boxNames(raw);
    for (const [i, b] of (raw || []).entries()) {
      const label = names[i];
      if (!label || (b && b.secret)) continue;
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

  const dates = () => (typeof module === "object" && module.exports ? require("./date-input") : self.DateInput);
  const boxLabel = v => str(v).replace(/\s+/g, " ").replace(/[:*]+$/, "").trim().toLowerCase();

  /** Values an assistant suggests for the window's boxes, made ready to offer (#1509). boxes: the window's, in
   *  screen order [{ label, kind, choices }]; suggestions: [{ box, value, from }]. Each suggestion is matched to
   *  one box by its label and its value put in the box's own form (a real date, a number, one of the list's
   *  choices); what can't be is skipped with the reason. → { ok: [{ index, label, value, from }], skipped: [{ box, why }] } */
  function suggestFor(boxes, suggestions, limit = 20) {
    const ok = [], skipped = [], used = new Set();
    const names = boxNames(boxes).map(boxLabel);
    for (const s of (Array.isArray(suggestions) ? suggestions : []).slice(0, 60)) {
      const want = boxLabel(s && s.box);
      const raw = s && s.value;
      const skip = why => skipped.push({ box: str(s && s.box).slice(0, 80), why });
      if (!want) { skip("No box named."); continue; }
      const index = names.indexOf(want);
      if (index < 0) { skip("No box in the open window has that label."); continue; }
      const b = boxes[index];
      if (b.secret) { skip("That box is not one to fill in for the person."); continue; }
      if (used.has(index)) { skip("Already suggested for that box."); continue; }
      let value = typeof raw === "boolean" ? (raw ? "ticked" : "not ticked") : str(raw).replace(/\s+/g, b.kind === "long text" ? " " : " ").trim();
      if (!value) { skip("No value given."); continue; }
      if (b.kind === "date") {
        value = dates().iso(value);
        if (!value) { skip("That isn't a date the box can take: give it as YYYY-MM-DD."); continue; }
      } else if (b.kind === "amount") {
        const n = value.replace(/[$,\s]/g, "");
        if (!/^-?\d+(\.\d+)?$/.test(n)) { skip("That box takes a number."); continue; }
        value = n;
      } else if (b.kind === "choice") {
        const hit = (b.choices || []).find(c => str(c).trim().toLowerCase() === value.toLowerCase());
        if (!hit || /^[—–-]+$/.test(str(hit).trim())) { skip(`That list offers: ${(b.choices || []).filter(c => !/^[—–-]*$/.test(str(c).trim())).slice(0, 12).join("; ")}.`); continue; }
        value = str(hit).trim();
      } else if (b.kind === "tick") {
        if (/^(ticked|yes|true|on|checked)$/i.test(value)) value = "ticked";
        else if (/^(not ticked|no|false|off|unchecked)$/i.test(value)) value = "not ticked";
        else { skip("A tick box is ticked or not ticked."); continue; }
      } else if (value.length > 2000) { skip("Too long for a suggestion: 2,000 characters at most."); continue; }
      if (ok.length >= limit) { skip(`Only ${limit} suggestions at a time.`); continue; }
      used.add(index);
      ok.push({ index, label: boxNames(boxes)[index], value, ...(str(s.from).trim() ? { from: str(s.from).trim().slice(0, 80) } : {}) });
    }
    return { ok, skipped };
  }

  /** "Exhibit 3, Pg 2" → { ref: "Exhibit 3", page: 2 }, or null when it names no page */
  function citeParts(cite) {
    const m = /^(.*?)[,\s]+(?:pg|page|p)\.?\s*(\d+)\s*$/i.exec(str(cite).trim());
    return m && m[1].trim() ? { ref: m[1].trim(), page: Number(m[2]) } : null;
  }

  return { allowed, find, pick, listing, plain, view, off, boxes, boxNames, suggestFor, citeParts, opens };
});
