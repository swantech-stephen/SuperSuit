// Shared module: the page an amount or a date came from (#1472). Any amount or date typed into a window can be
// pinned to a page of a document in the matter ("Fare paid" ← Exhibit 3, Pg 1), so the number can be shown with its
// proof when it counts. Kept with the case in caseData.fieldSources, by the window's title and the field's label.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.FieldSources = factory();
})(typeof self !== "undefined" ? self : this, function () {
  const str = v => String(v == null ? "" : v).replace(/\s+/g, " ").trim();

  /** "Airline refund: Fare paid" */
  const key = (title, label) => { const t = str(title), l = str(label).replace(/[:.]$/, ""); return l ? `${t ? `${t}: ` : ""}${l}`.slice(0, 160) : ""; };
  /** A row of a list in a window, by the row's own id: "Airline refund: Bag item #b3k9" */
  const rowKey = (title, kind, id) => { const k = key(title, kind), i = str(id); return k && i ? `${k} #${i}`.slice(0, 200) : ""; };
  /** How a pin's box or row reads to a person: "Fare paid", "Bag item: Laptop" */
  const plain = (label, pin) => { const l = str(label).replace(/ #\S+$/, ""); return pin && pin.name ? `${l}: ${pin.name}` : l; };
  /** Windows or boxes whose words changed in a later version: [old key or "Old title: " head, new]. A pin made
   *  under the old words moves to the new ones when the case is read, so rewording a window loses no pins. */
  const RENAMED = [];
  function migrate(caseData, renamed = RENAMED) {
    const all = caseData && caseData.fieldSources;
    if (!all || typeof all !== "object" || Array.isArray(all)) return 0;
    let moved = 0;
    for (const [from, to] of renamed) {
      for (const k of Object.keys(all)) {
        const next = k === from ? to : from.endsWith(": ") && k.startsWith(from) ? to + k.slice(from.length) : "";
        if (!next || next === k) continue;
        if (!all[next]) all[next] = all[k];
        delete all[k];
        moved++;
      }
    }
    return moved;
  }
  const store = caseData => (caseData.fieldSources && typeof caseData.fieldSources === "object" && !Array.isArray(caseData.fieldSources) ? caseData.fieldSources : (caseData.fieldSources = {}));
  /** "Exhibit 3, Pg 2" */
  const cite = pin => pin ? `${pin.ref}${pin.page ? `, Pg ${pin.page}` : ""}` : "";

  function get(caseData, k) {
    const pin = caseData && caseData.fieldSources && caseData.fieldSources[k];
    return pin && pin.ref ? pin : null;
  }
  /** Pins a field to a document's page. docs: [{ ref, pages }] as DocBrowser.list gives. → { pin } | { error } */
  function set(caseData, k, { ref, page, value, name } = {}, docs = []) {
    if (!str(k)) return { error: "Which amount or date is this the source for?" };
    const doc = docs.find(d => str(d.ref).toLowerCase() === str(ref).toLowerCase());
    if (!doc) return { error: `No document here is called ${str(ref) || "that"}.` };
    const n = page == null || page === "" ? 0 : Number(page);
    if (!Number.isInteger(n) || n < 0 || n > doc.pages) return { error: `${doc.ref} has ${doc.pages} page${doc.pages === 1 ? "" : "s"}.` };
    const pin = { ref: doc.ref, ...(n ? { page: n } : {}), ...(str(value) ? { value: str(value).slice(0, 80) } : {}), ...(str(name) ? { name: str(name).slice(0, 80) } : {}) };
    store(caseData)[str(k)] = pin;
    return { pin };
  }
  /** The pins of one window, for a draft made from it: [{ key, label, source, value }] */
  function forWindow(caseData, title) {
    const head = `${str(title)}: `;
    if (!str(title)) return [];
    return Object.entries((caseData && caseData.fieldSources) || {}).filter(([k, p]) => p && p.ref && k.startsWith(head))
      .map(([k, p]) => ({ key: k, label: plain(k.slice(head.length), p), source: cite(p), ...(p.value ? { value: p.value } : {}) }));
  }
  /** A pin made for one value, on a box that now holds another: the page may no longer support it */
  function stale(pin, value) {
    const norm = v => str(v).replace(/[$,\s]/g, "").replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1");
    return !!(pin && pin.value && str(value) && norm(pin.value) !== norm(value));
  }
  function remove(caseData, k) {
    if (!get(caseData, k)) return false;
    delete caseData.fieldSources[k];
    return true;
  }
  /** Every pin, for the agent and for a list: [{ field, source, value }] */
  function list(caseData) {
    return Object.entries((caseData && caseData.fieldSources) || {}).filter(([, p]) => p && p.ref).map(([field, p]) => ({ field, ...(p.name ? { name: p.name } : {}), source: cite(p), ...(p.value ? { value: p.value } : {}) }));
  }

  return { key, rowKey, plain, cite, get, set, remove, list, stale, forWindow, migrate, RENAMED };
});
