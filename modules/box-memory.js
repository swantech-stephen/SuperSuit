// Shared logic: say it once (#1513). What a person typed in a labelled box of one window ("Landlord: Harbor Homes
// LLC") is remembered with the matter, and offered when another window has an empty box of the same label. No AI:
// it is the matter's own words, offered back. Pure: the page reads the boxes and draws the offers.
//
//   BoxMemory.worth(box)                      is this a box whose value is worth remembering? { label, kind, type, value, secret }
//   BoxMemory.remember(caseData, box, window) keeps it (or forgets it, when the box was cleared in the window it came from)
//   BoxMemory.recall(caseData, boxes, opts)   → [{ box, value, why }] for the window's empty boxes
//   BoxMemory.forget(caseData, label), forgetAll(caseData), setOff(caseData, true): the person's say over it
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.BoxMemory = factory();
})(typeof self !== "undefined" ? self : this, function () {
  const str = v => String(v == null ? "" : v);
  const MAX = 200;

  // Labels that mean something different in every window
  const VAGUE = new Set(("name to from date dates notes note amount description details title what who when where why how other reason subject label kind type " +
    "status search filter find item items price cost total number time year month day city state zip county address phone email " +
    "first last full your their the answer question text value").split(" "));
  // Never spread around, whatever the window
  const PRIVATE = /pass(word|code|phrase)|\bpin\b|social security|\bssn\b|\bitin\b|card (number|no)|\bcvv\b|\bcvc\b|security code|routing|date of birth|\bdob\b|birth ?date|\bsecret\b|\btoken\b|api.?key/i;
  // Windows about the program, not the matter: what is typed there isn't the matter's
  const NOT_THE_MATTER = /\b(settings?|connectors?|account|sign.?in|log.?in|password|two.factor|claude|backup|plugins?|update|language|people with access|shared with me|say it once|packs)\b/i;

  /** The label as its key: "Landlord's name:", "Landlord (who you pay)" and "Landlord or manager" are all "landlord";
   *  "Your name" stays "your name" */
  function key(label) {
    let k = str(label).toLowerCase().replace(/\([^)]*\)/g, " ").replace(/[:*?]+\s*$/g, "").replace(/\s+/g, " ").trim();
    k = k.replace(/^(the|a|an) /, "");
    const base = k.replace(/(['’]s)? (full )?name$/, "");
    if (base && base !== k && !VAGUE.has(base)) k = base;
    // "Landlord or manager" and "Landlord or company" ask for the landlord
    const first = k.split(/,| or /)[0].trim();
    if (first !== k && first.length >= 3 && !VAGUE.has(first)) k = first;
    return k;
  }

  const numeric = v => /^[\s$€£]*[\d.,\s-]+%?$/.test(v);

  /** A box whose value could be offered elsewhere: one short line of text under a label that says what it is */
  function worth(box) {
    if (!box || box.secret) return false;
    if (str(box.kind || "text") !== "text") return false;
    if (/^(number|search|password|url)$/.test(str(box.type))) return false;
    const k = key(box.label);
    // "Full name" and "First name" don't say whose
    // an email or a phone is somebody's in each window, and one typed to invite a person isn't the matter's at all
    if (box.type === "email" || box.type === "tel" || /\b(e-?mail|phone|telephone|mobile|cell|fax)\b/.test(k)) return false;
    return k.length >= 3 && k.length <= 60 && !VAGUE.has(k) && !/^(full|first|middle|last|their|his|her) name$/.test(k) && !PRIVATE.test(str(box.label));
  }

  const counts = title => !!str(title).trim() && !NOT_THE_MATTER.test(str(title));
  /** Off for this matter: nothing new is remembered and nothing is offered (what was remembered stays until forgotten) */
  const isOff = caseData => !!(caseData && caseData.sayItOnceOff);
  function setOff(caseData, off) { if (off) caseData.sayItOnceOff = true; else delete caseData.sayItOnceOff; return isOff(caseData); }
  function forgetAll(caseData) { const n = Object.keys(store(caseData, false)).length; delete caseData.boxMemory; return n; }
  const store = (caseData, make) => (caseData.boxMemory && typeof caseData.boxMemory === "object" ? caseData.boxMemory : make ? (caseData.boxMemory = {}) : {});

  /** Keeps what was typed. → "kept", "forgotten" (cleared in the window it came from) or "" (nothing changed) */
  function remember(caseData, box, windowTitle, now = Date.now()) {
    if (!caseData || isOff(caseData) || !worth(box) || !counts(windowTitle)) return "";
    const k = key(box.label), v = str(box.value).replace(/\s+/g, " ").trim(), win = str(windowTitle).replace(/\s+/g, " ").trim().slice(0, 80);
    const mem = store(caseData, true);
    if (!v) {
      if (mem[k] && mem[k].window === win) { delete mem[k]; return "forgotten"; }
      return "";
    }
    // a line of text: not a paragraph, not a bare small number (a count, a price)
    if (v.length < 2 || v.length > 80 || (numeric(v) && v.replace(/\D/g, "").length < 6)) return "";
    if (mem[k] && mem[k].value === v) return "";
    mem[k] = { label: str(box.label).replace(/\s+/g, " ").replace(/[:*]+$/, "").trim().slice(0, 60), value: v, window: win, at: new Date(now).toISOString() };
    const keys = Object.keys(mem);
    if (keys.length > MAX) keys.sort((a, b) => str(mem[a].at).localeCompare(str(mem[b].at))).slice(0, keys.length - MAX).forEach(old => delete mem[old]);
    return "kept";
  }

  /** What the matter remembers for this window's empty boxes. boxes: in screen order; names: what each goes by
   *  (ShowScreen.boxNames), so "To (2)" can be told from "To". Not from the same window: a second entry there is
   *  usually about someone else. */
  function recall(caseData, boxes, { window: windowTitle = "", names = null, skip = null } = {}) {
    const mem = store(caseData, false), out = [], seen = new Set();
    const win = str(windowTitle).replace(/\s+/g, " ").trim().slice(0, 80);
    if (!counts(win) || isOff(caseData)) return out;
    (boxes || []).forEach((b, i) => {
      if (!worth(b) || str(b.value).trim()) return;
      const k = key(b.label), m = mem[k];
      const name = names ? names[i] : str(b.label);
      if (!m || !m.value || m.window === win || seen.has(k)) return;
      seen.add(k);
      if (skip && skip.has(name)) return;   // waiting already, or dismissed here: not moved on to the next box like it
      out.push({ box: name, value: m.value, why: `as in ${m.window}` });
    });
    return out;
  }

  function forget(caseData, label) {
    const mem = store(caseData, false), k = key(label);
    if (!mem[k]) return false;
    delete mem[k];
    return true;
  }

  const list = caseData => Object.entries(store(caseData, false)).map(([k, m]) => ({ key: k, ...m })).sort((a, b) => str(b.at).localeCompare(str(a.at)));

  return { key, worth, counts, remember, recall, forget, forgetAll, isOff, setOff, list, MAX };
});
