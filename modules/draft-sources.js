// Function Module: a draft carries the proof for its figures (#1477). A letter drafted from a window whose amounts
// or dates have a page pinned (field-source-pins.js) keeps that list. The editor shows it above the paper, each page
// one click away, with a button that writes them at the end of the letter as its enclosures.

/** The pins of the window a draft is being made from (the topmost open window), as the draft keeps them */
window.draftSourcesFromWindow = function draftSourcesFromWindow() {
  const open = [...document.querySelectorAll("dialog.app-dialog[open]")].filter(d => !d.classList.contains("fs-dialog"));
  const top = open[open.length - 1];
  const title = top && (top.querySelector(".app-dialog-title") || {}).textContent;
  return FieldSources.forWindow(caseData, title).map(({ label, source, value }) => ({ label, source, ...(value ? { value } : {}) }));
};

/** The strip above the paper: what each figure is from. Not part of the paper, so it isn't printed. */
window.renderDraftSources = function renderDraftSources(draft) {
  const box = document.getElementById("draftSources");
  if (!box) return;
  const list = (draft && draft.sources) || [];
  box.hidden = !list.length;
  box.innerHTML = list.length ? `
    <span class="draft-sources-head">Where this draft's figures come from</span>
    ${list.map((s, i) => `<button type="button" class="draft-source" data-ds="${i}" title="Open ${esc(s.source)}">${esc(s.label)}${s.value ? ` (${esc(s.value)})` : ""}: <strong>${esc(s.source)}</strong></button>`).join("")}
    <button type="button" class="btn btn-small" data-ds-enclose>List them as enclosures</button>` : "";
  box.onclick = e => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.hasAttribute("data-ds-enclose")) return addDraftEnclosures();
    const s = list[Number(b.dataset.ds)];
    const target = s && ExhibitRef.resolve(caseData, s.source);
    if (!target) return notify(`${s ? s.source : "That page"} isn't in this matter any more.`, "error");
    openPageViewer(target.kind, target.index, target.page || 0);
  };
};

/** Writes the pinned pages at the end of the open draft, once, as the letter's enclosures */
window.addDraftEnclosures = function addDraftEnclosures() {
  const draft = (caseData.drafts || []).find(d => d.id === activeDraftId);
  const paper = document.getElementById("pleadingPaper");
  if (!draft || !paper || !(draft.sources || []).length) return false;
  if (paper.querySelector("[data-enclosures]")) { notify("The enclosures are already listed at the end."); return false; }
  const block = document.createElement("div");
  block.setAttribute("data-enclosures", "1");
  block.innerHTML = `<p style="margin-top: 1.5em;"><strong>Enclosures</strong></p><ul>${draft.sources.map(s => `<li>${esc(s.source)}: ${esc(s.label)}${s.value ? ` (${esc(s.value)})` : ""}</li>`).join("")}</ul>`;
  (paper.firstElementChild && paper.children.length === 1 ? paper.firstElementChild : paper).appendChild(block);
  flushActiveDraft();
  notify("Listed at the end of the draft. Attach a copy of each page when you send it.");
  return true;
};
