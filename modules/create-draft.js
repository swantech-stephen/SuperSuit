// Function Module: createDraft
window.createDraft = function createDraft(type, title, html) {
  if (!Array.isArray(caseData.drafts)) caseData.drafts = [];
  const now = new Date().toISOString();
  const sameTitleCount = caseData.drafts.filter(d => d.title === title || d.title.startsWith(`${title} (`)).length;
  const draft = {
    id: newDraftId(),
    type,
    title: sameTitleCount ? `${title} (${sameTitleCount + 1})` : title,
    html,
    createdAt: now,
    updatedAt: now
  };
  // A draft made from a window whose amounts or dates have a page pinned keeps that list (#1477)
  const sources = draftSourcesFromWindow();
  if (sources.length) draft.sources = sources;
  caseData.drafts.unshift(draft);
  FactUsage.snapshot(caseData, draft); // the facts it repeats as they read now, so later corrections show
  renderDrafts();
  saveCaseState();
  logAI("Document Created", draft.title);
  openDraft(draft.id);
}
