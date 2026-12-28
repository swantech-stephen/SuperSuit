// Function Module: pin the page an amount or a date came from (#1472). In any window, an amount or a date box
// offers "Pin its page" while you are in it; once pinned, the box shows the page (Exhibit 3, Pg 1) and a click opens
// it. The pin is kept by the window's title and the box's label (FieldSources), so it survives the window redrawing.

/** The key for a box that holds an amount or a date and is the only one with its label in its window, or "" */
window.fieldSourceKey = function fieldSourceKey(el) {
  if (!el || el.tagName !== "INPUT" || el.disabled || el.readOnly || el.dataset.source === "off") return "";
  if (!(el.type === "date" || el.inputMode === "decimal" || el.getAttribute("inputmode") === "decimal")) return "";
  const dialog = el.closest("dialog.app-dialog");
  if (!dialog || dialog.classList.contains("fs-dialog")) return "";
  const label = testifyFieldLabel(el);
  if (!label || el.closest("table")) return "";   // a row of a list has no label of its own
  const same = [...dialog.querySelectorAll('input[type="date"], input[inputmode="decimal"]')].filter(x => testifyFieldLabel(x) === label);
  if (same.length !== 1) return "";
  return FieldSources.key((dialog.querySelector(".app-dialog-title") || {}).textContent, label);
};

/** Draws (or takes away) the chip after a box */
window.drawFieldSourceChip = function drawFieldSourceChip(el, offer = false) {
  const key = fieldSourceKey(el);
  const next = el.nextElementSibling && el.nextElementSibling.classList.contains("fs-chip") ? el.nextElementSibling : null;
  const pin = key && FieldSources.get(caseData, key);
  if (!key || (!pin && !offer)) { if (next && !next.matches(":focus")) next.remove(); return; }
  const chip = next || document.createElement("button");
  chip.type = "button";
  // The box held another value when the page was pinned: ask the person to look again
  const stale = FieldSources.stale(pin, el.value);
  chip.className = `fs-chip${pin ? " fs-pinned" : ""}${stale ? " fs-stale" : ""}`;
  chip.dataset.fsKey = key;
  // The chip sits beside its box, often inside the box's label. Its words are drawn by the stylesheet from
  // data-words and it has no aria-label or title, so looking a box up by its label's words finds the box alone.
  chip.dataset.words = pin ? `${FieldSources.cite(pin)}${stale ? ` (was ${pin.value}: check)` : ""}` : "Pin its page";
  if (!next) el.after(chip);
};

/** A row of a list (#1477): the part of the row marked data-source-row="<the row's id>" gets a chip of its own.
 *  data-source-label says what the rows are ("Bag item"), data-source-name which one ("Laptop") and
 *  data-source-value what it says ("1200.00"). The pin is kept by the row's id, so it follows the row. */
window.rowSourceKey = function rowSourceKey(host) {
  const dialog = host && host.closest("dialog.app-dialog");
  if (!dialog || !host.dataset.sourceRow) return "";
  return FieldSources.rowKey((dialog.querySelector(".app-dialog-title") || {}).textContent, host.dataset.sourceLabel || "Row", host.dataset.sourceRow);
};
window.drawRowSourceChips = function drawRowSourceChips() {
  document.querySelectorAll("dialog.app-dialog[open] [data-source-row]").forEach(host => {
    const key = rowSourceKey(host);
    if (!key) return;
    const pin = FieldSources.get(caseData, key);
    const have = host.lastElementChild && host.lastElementChild.classList.contains("fs-chip") ? host.lastElementChild : null;
    const stale = FieldSources.stale(pin, host.dataset.sourceValue);
    const cls = `fs-chip fs-row${pin ? " fs-pinned" : ""}${stale ? " fs-stale" : ""}`;
    const words = pin ? `${FieldSources.cite(pin)}${stale ? ` (was ${pin.value}: check)` : ""}` : "Pin its page";
    if (have && have.className === cls && have.dataset.words === words && have.dataset.fsKey === key) return;
    const chip = have || document.createElement("button");
    chip.type = "button";
    chip.className = cls;
    chip.dataset.fsKey = key;
    chip.dataset.words = words;
    if (!have) host.append(chip);
  });
};

/** Every box and row that can be pinned in the windows open now: [{ field, value, name }] (for the assistant) */
window.fieldSourcesOnScreen = function fieldSourcesOnScreen() {
  const out = [], seen = new Set();
  const add = (field, value, name) => { if (field && !seen.has(field)) { seen.add(field); out.push({ field, ...(value ? { value } : {}), ...(name ? { name } : {}) }); } };
  document.querySelectorAll('dialog.app-dialog[open] input[type="date"], dialog.app-dialog[open] input[inputmode="decimal"]').forEach(el => add(fieldSourceKey(el), el.value));
  document.querySelectorAll("dialog.app-dialog[open] [data-source-row]").forEach(h => add(rowSourceKey(h), h.dataset.sourceValue || "", h.dataset.sourceName || ""));
  return out;
};

/** Pinned chips for every box in the open windows; called when a window draws */
window.drawFieldSourceChips = function drawFieldSourceChips() {
  drawRowSourceChips();
  if (!caseData.fieldSources || !Object.keys(caseData.fieldSources).length) return;
  document.querySelectorAll('dialog.app-dialog[open] input[type="date"], dialog.app-dialog[open] input[inputmode="decimal"]').forEach(el => drawFieldSourceChip(el, el === document.activeElement));
};

/** Opens a pinned page over the window */
window.openFieldSourcePage = function openFieldSourcePage(key) {
  const pin = FieldSources.get(caseData, key);
  const target = pin && ExhibitRef.resolve(caseData, FieldSources.cite(pin));
  if (!target) { notify(pin ? `${FieldSources.cite(pin)} isn't in this matter any more.` : "No page is pinned here.", "error"); return; }
  openPageViewer(target.kind, target.index, target.page || 0);
};

/** The window that pins, changes or removes a box's page */
window.pinFieldSource = async function pinFieldSource(key, value = "", name = "") {
  const docs = DocBrowser.list(caseData);
  const pin = FieldSources.get(caseData, key);
  if (!docs.length) { notify("Add the document first (Add files), then pin its page here.", "error"); return null; }
  const e = esc;
  const wrap = document.createElement("div");
  wrap.className = "fs-pick";
  wrap.innerHTML = `
    <p class="field-hint">Which page shows <strong>${e(FieldSources.plain(key, { name }))}</strong>${value ? ` (${e(value)})` : ""}?</p>
    ${FieldSources.stale(pin, value) ? `<p class="fs-pick-stale">This was pinned when the box said ${e(pin.value)}. If the page still shows ${e(value)}, pin it again.</p>` : ""}
    <label>Document <select class="field-input" name="ref">${docs.map(d => `<option value="${e(d.ref)}"${pin && pin.ref === d.ref ? " selected" : ""}>${e(d.ref)}${d.title ? `: ${e(String(d.title).slice(0, 60))}` : d.file ? `: ${e(String(d.file).slice(0, 60))}` : ""}</option>`).join("")}</select></label>
    <label>Page <input class="field-input" name="page" inputmode="numeric" data-source="off" value="${pin && pin.page ? pin.page : 1}"></label>
    <p class="fs-pick-msg" aria-live="polite"></p>`;
  const actions = [{ label: "Pin this page", value: "pin", variant: "primary" }, ...(pin ? [{ label: "Open the page", value: "open" }, { label: "Unpin", value: "unpin" }] : []), { label: "Cancel", value: "cancel" }];
  const shown = openDialog({ title: "Where this came from", content: wrap, actions });
  wrap.closest("dialog").classList.add("fs-dialog");
  const choice = await shown;
  if (choice === "open") { openFieldSourcePage(key); return pin; }
  if (choice === "unpin") { FieldSources.remove(caseData, key); saveCaseState(); drawFieldSourceChips(); document.querySelectorAll(`.fs-chip[data-fs-key="${CSS.escape(key)}"]`).forEach(c => c.remove()); return null; }
  if (choice !== "pin") return pin;
  const out = FieldSources.set(caseData, key, { ref: wrap.querySelector('[name="ref"]').value, page: wrap.querySelector('[name="page"]').value.trim(), value, name }, docs);
  if (out.error) { notify(out.error, "error"); return pin; }
  saveCaseState();
  drawFieldSourceChips();
  notify(`${FieldSources.plain(key, out.pin)} is pinned to ${FieldSources.cite(out.pin)}`);
  return out.pin;
};

window.initFieldSourcePins = function initFieldSourcePins() {
  // While you are in an amount or date box, it offers to pin its page
  document.addEventListener("focusin", e => { if (fieldSourceKey(e.target)) drawFieldSourceChip(e.target, true); });
  document.addEventListener("focusout", e => {
    const el = e.target;
    if (!el || el.tagName !== "INPUT") return;
    setTimeout(() => { if (el.isConnected && document.activeElement !== el.nextElementSibling) drawFieldSourceChip(el, false); }, 150);
  });
  // On the press, not the click: leaving the box can make its window redraw, which would take the chip away
  // before a click reached it. A click with no press is the keyboard.
  const press = e => {
    const chip = e.target.closest && e.target.closest(".fs-chip");
    if (!chip || (e.type === "click" && e.detail !== 0)) { if (chip) { e.preventDefault(); e.stopPropagation(); } return; }
    e.preventDefault();
    e.stopPropagation();
    const host = chip.classList.contains("fs-row") ? chip.parentElement : null;
    if (host) { pinFieldSource(chip.dataset.fsKey, host.dataset.sourceValue || "", host.dataset.sourceName || ""); return; }
    const box = chip.previousElementSibling;
    pinFieldSource(chip.dataset.fsKey, box && box.value ? box.value : "");
  };
  document.addEventListener("pointerdown", press, true);
  document.addEventListener("click", press, true);
  // A row taken off its list takes its pin with it: after a click in a window, a pinned row that is gone from a
  // window that is still open (and still shows rows of that kind, or none) was removed
  document.addEventListener("click", e => {
    const dialog = e.target.closest && e.target.closest("dialog.app-dialog");
    const hosts = dialog ? [...dialog.querySelectorAll("[data-source-row]")] : [];
    if (!hosts.length || e.target.closest(".fs-chip")) return;
    const before = hosts.map(h => rowSourceKey(h)).filter(k => FieldSources.get(caseData, k));
    if (!before.length) return;
    setTimeout(() => {
      if (!dialog.isConnected || !dialog.open) return;
      const now = new Set([...dialog.querySelectorAll("[data-source-row]")].map(h => rowSourceKey(h)));
      const gone = before.filter(k => !now.has(k));
      if (gone.length !== 1) return;   // one row removed; a window drawn another way is left alone
      FieldSources.remove(caseData, gone[0]);
      saveCaseState();
    }, 200);
  }, true);
  // A window that redraws itself gets its pinned chips back
  let due = 0;
  new MutationObserver(() => { if (due) return; due = setTimeout(() => { due = 0; drawFieldSourceChips(); }, 80); }).observe(document.body, { childList: true, subtree: true });
};
