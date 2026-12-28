// Function Module: the toolbar's More button (#1518). On a phone the toolbar keeps what is used every day (new
// document, the menus, Testify, Waiting on you) and folds the rest (Undo, save, share, File, Demos, the case board,
// the phone links, the tour) under More, so the matter shows on the first screen. On a wider screen there is no
// More button and nothing is folded (styles/toolbar-more.css).
window.toggleToolbarMore = function toggleToolbarMore(open) {
  const bar = document.querySelector("#workspace .header-actions"), btn = document.getElementById("toolbarMoreBtn");
  if (!bar || !btn) return false;
  const on = typeof open === "boolean" ? open : !bar.classList.contains("toolbar-more-open");
  bar.classList.toggle("toolbar-more-open", on);
  btn.setAttribute("aria-expanded", String(on));
  btn.textContent = on ? "Less" : "More";
  return on;
};
