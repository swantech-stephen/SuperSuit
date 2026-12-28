// Function Module: say it once (#1513). What is typed in a labelled box of one window is remembered with the matter
// (box-memory.js), and offered in the suggestions tray (box-suggestions.js) when another window has an empty box of
// the same label: "Landlord: Harbor Homes LLC, as in Security deposit". Nothing is filled in until Use is pressed.

/** A window's title, as the memory names it */
function sayItOnceWindow(dialog) {
  return String((dialog && dialog.querySelector(".app-dialog-title") || {}).textContent || "").replace(/\s+/g, " ").trim();
}

/** Offers what the matter remembers for the window's empty boxes. → how many were offered */
window.offerRememberedBoxes = function offerRememberedBoxes(dialog = topAppWindow()) {
  if (!dialog || !dialog.open || !window.caseData || !Object.keys(caseData.boxMemory || {}).length) return 0;
  const title = sayItOnceWindow(dialog);
  if (!BoxMemory.counts(title)) return 0;
  const boxes = screenBoxes(dialog);
  const waiting = new Set([...dialog.querySelectorAll(".bx-sug")].map(r => r.dataset.bxBox));
  const skip = new Set([...(dialog.__bxDismissed || []), ...waiting]);
  const found = BoxMemory.recall(caseData, boxes, { window: title, names: ShowScreen.boxNames(boxes), skip });
  found.forEach(s => addBoxSuggestionRow(dialog, { label: s.box, value: s.value, why: s.why }));
  return found.length;
};

/** Watches a window while it is open: its boxes can arrive after it opens (a form behind an Add button) */
window.watchRememberedBoxes = function watchRememberedBoxes(dialog) {
  if (!dialog || dialog.__bxWatch || !dialog.classList.contains("app-dialog")) return;
  const content = dialog.querySelector(".app-dialog-content");
  if (!content) return;
  let timer = 0;
  const look = () => { clearTimeout(timer); timer = setTimeout(() => { if (dialog.open) offerRememberedBoxes(dialog); }, 150); };
  dialog.__bxWatch = new MutationObserver(look);
  dialog.__bxWatch.observe(content, { childList: true, subtree: true });
  dialog.addEventListener("close", () => { clearTimeout(timer); dialog.__bxWatch.disconnect(); }, { once: true });
  look();
};

/** Remembers what is typed in a window's boxes. Bound once in init.js. */
window.initSayItOnce = function initSayItOnce() {
  document.addEventListener("change", event => {
    const el = event.target;
    const dialog = el && el.closest && el.closest("dialog.app-dialog");
    if (!dialog || !/^(INPUT)$/.test(el.tagName) || !window.caseData) return;
    const box = screenBoxes(dialog).find(b => b.el === el);
    if (!box) return;
    if (BoxMemory.remember(caseData, box, sayItOnceWindow(dialog))) saveCaseState();
  }, true);   // before the window's own handler, which may draw the window again and take the box away
};

/** The window that shows what is remembered: forget one, forget all, or turn the offers off for this matter.
 *  Reached from the tray ("What's remembered") and Ctrl+K. */
window.openSayItOnce = async function openSayItOnce() {
  const wrap = document.createElement("div");
  wrap.className = "sio";
  const draw = () => {
    const items = BoxMemory.list(caseData), off = BoxMemory.isOff(caseData);
    wrap.innerHTML = `
      <p class="field-hint">What you type in a labelled box of one window (an employer, a landlord, a claim number) is kept here with this matter and offered when another window asks for the same thing. Nothing is filled in until you press Use. No AI is involved. Dates, amounts, long text and passwords are never kept.</p>
      <label class="sio-switch"><input type="checkbox" id="sioOn"${off ? "" : " checked"}> <strong>Offer what I typed before</strong></label>
      ${items.length ? `<table class="sio-table"><thead><tr><th>Box</th><th>What you typed</th><th>In</th><th></th></tr></thead><tbody>${items.map(m => `
        <tr><td data-no-translate>${esc(m.label)}</td><td data-no-translate><strong>${esc(m.value)}</strong></td><td data-no-translate>${esc(m.window)}</td>
          <td><button type="button" class="btn btn-small sio-forget" data-label="${esc(m.label)}" aria-label="Forget ${esc(m.label)}">Forget</button></td></tr>`).join("")}</tbody></table>
        <button type="button" class="btn btn-small sio-all">Forget all ${items.length}</button>`
        : '<p class="muted">Nothing is remembered yet.</p>'}`;
  };
  wrap.addEventListener("change", ev => {
    if (ev.target.id !== "sioOn") return;
    BoxMemory.setOff(caseData, !ev.target.checked);
    if (!ev.target.checked) document.querySelectorAll(".bx-sug[data-bx-why]").forEach(r => r.querySelector(".bx-sug-no")?.click());
    saveCaseState();
    draw();
    wrap.querySelector("#sioOn")?.focus();
  });
  wrap.addEventListener("click", ev => {
    const one = ev.target.closest(".sio-forget"), all = ev.target.closest(".sio-all");
    if (!one && !all) return;
    if (one) BoxMemory.forget(caseData, one.dataset.label); else BoxMemory.forgetAll(caseData);
    saveCaseState();
    draw();
  });
  draw();
  await openDialog({ title: "Say it once: what is remembered", content: wrap, actions: [{ label: "Done", value: null, variant: "primary" }] });
};
