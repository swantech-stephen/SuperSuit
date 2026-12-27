// Function Module: the problems log on the page (#1486). Notes script errors and promises nothing caught, sends
// them to the server (cleaned by problems.js: no case text) so a linked AI app can read them too, and lists them
// from the version tag's window. The server adds its own.

window.noteProblem = function noteProblem(entry) {
  if (window.IS_DEMO) return;
  const open = document.querySelector("dialog[open] h2, dialog[open] h3");
  const e = Problems.clean({ ...entry, where: "page", window: open ? open.textContent : "", commit: (versionState.info || {}).commit, at: Date.now() });
  if (!e) return;
  problemsState.waiting.push(e);
  clearTimeout(problemsState.timer);
  problemsState.timer = setTimeout(sendProblems, 800);
};

window.sendProblems = async function sendProblems() {
  const batch = problemsState.waiting.splice(0, 20);
  if (!batch.length) return;
  try { await fetch("/api/problems", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ problems: batch }) }); } catch {}
  renderProblemsCount();
};

window.loadProblems = async function loadProblems() {
  if (window.IS_DEMO) return [];
  try { const res = await fetch("/api/problems"); if (res.ok) problemsState.list = (await res.json()).problems || []; } catch {}
  return problemsState.list;
};

/** The version tag carries a dot when something went wrong since this page opened */
window.renderProblemsCount = async function renderProblemsCount() {
  const list = await loadProblems();
  const fresh = Problems.since(list, problemsState.openedAt).length;
  const tag = document.getElementById("versionTag");
  if (tag) { tag.classList.toggle("has-problems", fresh > 0); if (fresh > 0) tag.title = `${fresh} problem${fresh === 1 ? "" : "s"} since this page opened. Press for the list.`; }
  return fresh;
};

window.openProblems = async function openProblems() {
  const list = await loadProblems();
  const wrap = document.createElement("div");
  wrap.className = "problems-window";
  wrap.innerHTML = list.length
    ? `<p class="muted">What went wrong on this page and on the server, newest first. Only what the code said about itself is kept: nothing from your documents or what you typed.</p>
       <ol class="problems-list">${Problems.lines(list).map((l, i) => `<li class="problems-${esc(list[i].where)}">${esc(l)}</li>`).join("")}</ol>`
    : `<p>No problems recorded.</p><p class="muted">Errors on this page and on the server are listed here when they happen.</p>`;
  const choice = await openDialog({ title: "Problems", content: wrap, actions: [
    ...(list.length ? [{ label: "Copy", value: "copy", variant: "primary" }, { label: "Clear", value: "clear" }] : []),
    { label: "Close", value: "close" }] });
  if (choice === "copy") {
    const v = versionState.info || {};
    try { await navigator.clipboard.writeText(`SuperSuit ${AppVersion.label(v)}\n${Problems.lines(list).join("\n")}`); notify("Copied.", "success"); } catch { notify("Copying didn't work in this browser.", "error"); }
  }
  if (choice === "clear") {
    try { await fetch("/api/problems", { method: "DELETE" }); } catch {}
    problemsState.list = []; problemsState.openedAt = Date.now();
    renderProblemsCount();
    notify("Cleared.", "success");
  }
  return list;
};

window.initProblems = function initProblems() {
  if (window.IS_DEMO) return;
  window.addEventListener("error", ev => { if (ev && ev.message) noteProblem({ kind: "error", message: ev.message, source: ev.filename, line: ev.lineno }); });
  window.addEventListener("unhandledrejection", ev => {
    const r = ev && ev.reason;
    const frame = String((r && r.stack) || "").match(/(https?:\/\/[^\s)]+?):(\d+):\d+/);
    noteProblem({ kind: "promise", message: (r && r.message) || String(r || "A step failed without saying why"), source: frame ? frame[1] : "", line: frame ? frame[2] : 0 });
  });
  setTimeout(renderProblemsCount, 4000);
};
