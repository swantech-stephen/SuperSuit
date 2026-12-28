// Function Module: suggestions for a window's boxes (#1509). An assistant that can see the open window's boxes
// (look_at_screen) can suggest what goes in them: the suggestions wait in a tray at the top of the window, each with
// the page it came from, and nothing is typed until the person presses Use. (Not inside the box's label: its
// buttons would become part of the box's name for a screen reader.) Use fills the box the way typing does (the window's own
// handlers save it) and, when the suggestion names a page and the box can be pinned, pins that page as its source.

/** The app window on top, or null: not the page viewer, not a draft */
window.topAppWindow = function topAppWindow() {
  return [...document.querySelectorAll("dialog.app-dialog[open]")].filter(d => !d.classList.contains("page-viewer") && !d.classList.contains("fs-dialog")).pop() || null;
};

/** The boxes of a window, in screen order: [{ el, label, kind, value, choices, secret, from }] */
window.screenBoxes = function screenBoxes(dialog = topAppWindow()) {
  if (!dialog) return [];
  const text = el => String((el && el.textContent) || "").replace(/\s+/g, " ").trim();
  return [...dialog.querySelectorAll("input, textarea, select")]
    .filter(el => el.offsetParent !== null && !el.disabled && !el.readOnly && !/^(hidden|file|button|submit|range|color)$/.test(el.type))
    .map(el => {
      const key = fieldSourceKey(el);
      const pin = key ? FieldSources.get(caseData, key) : null;
      const kind = el.tagName === "SELECT" ? "choice" : el.tagName === "TEXTAREA" ? "long text" : el.type === "checkbox" || el.type === "radio" ? "tick"
        : el.type === "date" ? "date" : el.inputMode === "decimal" || el.getAttribute("inputmode") === "decimal" ? "amount" : "text";
      return {
        el, kind, type: el.type || "", label: testifyFieldLabel(el),
        secret: el.type === "password" || /password|token|secret|api.?key/i.test(`${el.name} ${el.id} ${el.autocomplete}`),
        value: kind === "tick" ? (el.checked ? "ticked" : "not ticked") : el.tagName === "SELECT" ? text(el.selectedOptions[0]) : el.value,
        choices: el.tagName === "SELECT" ? [...el.options].map(o => text(o)) : null,
        from: pin ? FieldSources.cite(pin) : ""
      };
    });
};

/** Takes away the suggestions waiting in a window (all open windows when none is given) */
window.clearBoxSuggestions = function clearBoxSuggestions(dialog) {
  const n = (dialog || document).querySelectorAll(".bx-sug").length;
  (dialog || document).querySelectorAll(".bx-tray").forEach(t => t.remove());
  document.querySelectorAll(".bx-target").forEach(el => el.classList.remove("bx-target"));
  return n;
};

/** The tray at the top of a window, made when asked for. It sits outside the window's own content, so a window
 *  that draws itself again keeps its suggestions. */
function boxSuggestionTray(dialog, make) {
  let tray = dialog.querySelector(".bx-tray");
  if (tray || !make) return tray;
  tray = document.createElement("div");
  tray.className = "bx-tray";
  tray.setAttribute("role", "region");
  tray.setAttribute("aria-label", "Suggestions for this window");
  tray.innerHTML = `<div class="bx-tray-head"><strong>Suggested for this window</strong><button type="button" class="bx-clear">Dismiss all</button></div>
    <p class="bx-tray-hint">Nothing is filled in until you press Use.</p><ul class="bx-list"></ul>`;
  const content = dialog.querySelector(".app-dialog-content");
  if (content) content.parentElement.insertBefore(tray, content); else dialog.prepend(tray);
  return tray;
}

/** One suggestion in a window's tray, in place of any already waiting for that box. cite: the page it came from
 *  (a button that opens it); why: where else it comes from, in words ("as in Security deposit", #1513). */
window.addBoxSuggestionRow = function addBoxSuggestionRow(dialog, { label, value, cite = "", why = "" }) {
  const list = boxSuggestionTray(dialog, true).querySelector(".bx-list");
  [...list.children].filter(li => li.dataset.bxBox === label).forEach(li => li.remove());
  const row = document.createElement("li");
  row.className = "bx-sug";
  row.dataset.bxBox = label;
  row.dataset.bxValue = value;
  if (cite) row.dataset.bxFrom = cite;
  if (why) {
    row.dataset.bxWhy = why;
    // remembered from another window (#1513): the tray says where to see and clear what is remembered
    const tray = list.closest(".bx-tray");
    if (!tray.querySelector(".bx-remembered")) tray.querySelector(".bx-clear").insertAdjacentHTML("beforebegin", '<button type="button" class="bx-remembered">What\'s remembered</button>');
  }
  // a date reads as a date (the box still gets 2027-05-24)
  const shown = /^\d{4}-\d{2}-\d{2}$/.test(value) ? ClerkDates.formatDate(value) : value;
  row.innerHTML = `<span class="bx-sug-text"><span class="bx-sug-box" data-no-translate>${esc(label)}</span>: <strong data-no-translate>${esc(shown.length > 90 ? `${shown.slice(0, 90)}…` : shown)}</strong>${why ? ` <span class="bx-sug-why" data-no-translate>${esc(why)}</span>` : ""}</span>
    <span class="bx-sug-btns">${cite ? `<button type="button" class="bx-sug-from" data-no-translate title="Open the page">${esc(window.screenDialect === "records" ? RecordsWording.words(cite) : cite)}</button>` : ""}
    <button type="button" class="bx-sug-use" aria-label="Use ${esc(value)} for ${esc(label)}">Use</button>
    <button type="button" class="bx-sug-no" aria-label="Dismiss the suggestion for ${esc(label)}" title="Dismiss">✕</button></span>`;
  list.appendChild(row);
  return row;
};

/** The box a suggestion is for, found again by its label (the window may have drawn itself since) */
function boxOfSuggestion(row) {
  const dialog = row.closest("dialog");
  const boxes = screenBoxes(dialog);
  const at = ShowScreen.boxNames(boxes).indexOf(String(row.dataset.bxBox || ""));
  return at >= 0 ? boxes[at] : null;
}

/** Puts suggestions in the top window's tray: [{ box, value, from }] → { window, offered: [...], skipped: [...] } */
window.offerBoxSuggestions = function offerBoxSuggestions(suggestions) {
  const dialog = topAppWindow();
  if (!dialog) return { error: "No window is open." };
  const boxes = screenBoxes(dialog);
  const { ok, skipped } = ShowScreen.suggestFor(boxes, suggestions);
  const docs = DocBrowser.list(caseData);
  const offered = [];
  for (const s of ok) {
    const box = boxes[s.index];
    // The page it is said to come from has to be one the matter has, or the suggestion is offered without it
    const parts = s.from ? ShowScreen.citeParts(s.from) : null;
    const doc = parts ? docs.find(d => d.ref.toLowerCase() === parts.ref.toLowerCase()) : null;
    const cite = doc && parts.page >= 1 && parts.page <= (doc.pages || 1) ? `${doc.ref}, Pg ${parts.page}` : "";
    if (box.value && box.value === s.value && box.kind !== "tick") { skipped.push({ box: s.label, why: "The box already says that." }); continue; }
    if (s.from && !cite) skipped.push({ box: s.label, why: `"${s.from}" isn't a page in this matter, so the suggestion is offered without a source.` });
    addBoxSuggestionRow(dialog, { label: s.label, value: s.value, cite });
    offered.push({ box: s.label, value: s.value, ...(cite ? { from: cite } : {}) });
  }
  return { window: String((dialog.querySelector(".app-dialog-title") || {}).textContent || "").replace(/\s+/g, " ").trim(), offered, skipped };
};

/** Takes one suggestion out of its tray, and the tray with it when it was the last */
function dropBoxSuggestion(row) {
  const tray = row.closest(".bx-tray");
  row.remove();
  document.querySelectorAll(".bx-target").forEach(el => el.classList.remove("bx-target"));
  if (tray && !tray.querySelector(".bx-sug")) tray.remove();
}

/** The person pressed Use: the value goes in the box as if typed, and the page it came from is pinned when it can be */
window.useBoxSuggestion = function useBoxSuggestion(row) {
  const box = row && boxOfSuggestion(row);
  if (!box) { if (row) { notify("That box isn't in the window any more.", "error"); dropBoxSuggestion(row); } return false; }
  const el = box.el;
  const value = row.dataset.bxValue;
  if (el.tagName === "SELECT") {
    const opt = [...el.options].find(o => String(o.textContent).replace(/\s+/g, " ").trim() === value);
    if (!opt) { dropBoxSuggestion(row); return false; }
    el.value = opt.value;
  } else if (el.type === "checkbox" || el.type === "radio") el.checked = value === "ticked";
  else el.value = value;
  const cite = row.dataset.bxFrom || "";
  const key = fieldSourceKey(el);
  dropBoxSuggestion(row);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  const parts = cite ? ShowScreen.citeParts(cite) : null;
  if (parts && key) {
    const out = FieldSources.set(caseData, key, { ref: parts.ref, page: parts.page, value: el.value }, DocBrowser.list(caseData));
    if (!out.error) { saveCaseState(); drawFieldSourceChips(); }
  }
  if (el.isConnected) el.focus();
  return true;
};

/** Clicks on a suggestion (Use, Dismiss, the page it came from, Dismiss all), and pointing at one shows its box.
 *  Bound once in init.js. */
window.initBoxSuggestions = function initBoxSuggestions() {
  document.addEventListener("click", event => {
    const btn = event.target.closest && event.target.closest(".bx-tray button");
    if (!btn) return;
    event.preventDefault();
    const dialog = btn.closest("dialog");
    const dismissed = dialog.__bxDismissed || (dialog.__bxDismissed = new Set());
    if (btn.classList.contains("bx-remembered")) { openSayItOnce(); return; }
    if (btn.classList.contains("bx-clear")) { dialog.querySelectorAll(".bx-sug").forEach(r => dismissed.add(r.dataset.bxBox)); clearBoxSuggestions(dialog); return; }
    const row = btn.closest(".bx-sug");
    if (!row) return;
    if (btn.classList.contains("bx-sug-use")) useBoxSuggestion(row);
    else if (btn.classList.contains("bx-sug-no")) { dismissed.add(row.dataset.bxBox); dropBoxSuggestion(row); }
    else if (btn.classList.contains("bx-sug-from")) {
      const target = ExhibitRef.resolve(caseData, row.dataset.bxFrom);
      if (target) openPageViewer(target.kind, target.index, target.page || 0, btn);
    }
  });
  const point = event => {
    const row = event.target.closest && event.target.closest(".bx-sug");
    document.querySelectorAll(".bx-target").forEach(el => el.classList.remove("bx-target"));
    if (!row || event.type === "mouseout" || event.type === "focusout") return;
    const box = boxOfSuggestion(row);
    if (box) box.el.classList.add("bx-target");
  };
  ["mouseover", "mouseout", "focusin", "focusout"].forEach(type => document.addEventListener(type, event => { if (event.target.closest && event.target.closest(".bx-tray")) point(event); }));
};
