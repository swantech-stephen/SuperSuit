// Function Module: the version tag in the header and update in place (#1484). The tag shows the version and commit
// the server runs. It says when this page is older than the code on the computer (Reload), when the server is
// (Restart) and, after a check, when the repository has newer commits (Update). Update pulls, restarts the server
// when it has to and reloads the page; everyone stays signed in. Wording and the rules: app-version.js. The
// server's side: app-update-server.js.

const versionApi = async (url, body) => {
  const res = await fetch(url, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "SuperSuit didn't answer.");
  return data;
};

/** Asks the server where things stand; reloads the page when an update asked every page to */
window.checkVersionTag = async function checkVersionTag() {
  if (window.IS_DEMO) return null;
  let info;
  try { info = await versionApi("/api/version"); } catch { return versionState.info; }   // the server may be starting again
  const first = !versionState.loaded;
  if (first) versionState.loaded = info;
  versionState.info = info;
  renderVersionTag();
  if (AppVersion.shouldReload(info, versionState.loaded)) reloadForNewVersion();
  else if (first) checkWhatsNew();
  return info;
};

window.renderVersionTag = function renderVersionTag() {
  const tag = document.getElementById("versionTag");
  if (!tag) return;
  const info = versionState.info;
  tag.hidden = !info || !info.version;
  if (tag.hidden) return;
  const state = AppVersion.state(info, versionState.loaded);
  tag.textContent = AppVersion.label(info) + (AppVersion.SHORT[state] ? ` · ${AppVersion.SHORT[state]}` : "");
  tag.classList.toggle("is-warn", state !== "current");
  if (!tag.classList.contains("has-problems")) tag.title = AppVersion.WORDS[state] || "The version of SuperSuit that is running";
  tag.dataset.state = state;
};

/** Saves the case, then reloads. Waits when a window is open or something is being typed, so nothing typed is lost. */
window.reloadForNewVersion = async function reloadForNewVersion(force = false) {
  const busy = document.querySelector("dialog[open]") || /^(INPUT|TEXTAREA)$/.test((document.activeElement || {}).tagName || "") || (document.activeElement || {}).isContentEditable;
  if (busy && !force) {
    if (!versionState.told) { versionState.told = true; notify("SuperSuit was updated. This page reloads when you close this window, or press the version tag at the top.", "info"); }
    versionState.loaded = { ...versionState.loaded, reloadAt: 0, boot: "" };   // the tag now reads Reload, and the next look tries again
    renderVersionTag();
    return false;
  }
  try { if (typeof writeCaseToBrowser === "function" && caseStateLoaded) await writeCaseToBrowser(); } catch {}
  location.reload();
  return true;
};

/** Pull, restart and reload, as asked. Waits for the server to come back, then reloads this page. */
window.updateApp = async function updateApp(want = {}) {
  if (versionState.updating) return { error: "An update is already under way." };
  versionState.updating = true;
  let out;
  try {
    try { if (typeof writeCaseToBrowser === "function" && caseStateLoaded) await writeCaseToBrowser(); } catch {}
    out = await versionApi("/api/version/update", want);
  } catch (err) { versionState.updating = false; notify(err.message, "error"); return { error: err.message }; }
  if (out.error) { versionState.updating = false; notify(out.error, "error"); return out; }
  notify(out.summary || "Updated.", out.restartNeeded ? "info" : "success");
  if (out.restarting) {
    // The server goes away for a moment: wait for the new one, whose boot differs
    const before = (versionState.info || {}).boot;
    for (let i = 0; i < 90; i++) {
      await new Promise(r => setTimeout(r, 1000));
      try { const now = await versionApi("/api/version"); if (now.boot && now.boot !== before) break; } catch {}
    }
  }
  versionState.updating = false;
  if (out.reload && want.stay !== true) await reloadForNewVersion(true);
  else await checkVersionTag();
  return out;
};

/** The tag's window: what is running, and the buttons */
window.openVersionTag = async function openVersionTag() {
  const info = await checkVersionTag() || versionState.info;
  if (!info) return;
  const problems = await loadProblems();
  const e = esc;
  const draw = (i, note = "") => {
    const state = AppVersion.state(i, versionState.loaded);
    return `
      <p><strong>${e(AppVersion.label(i))}</strong>${i.branch ? ` <span class="muted">on ${e(i.branch)}</span>` : ""}${i.commitDate ? ` <span class="muted">· ${e(new Date(i.commitDate).toLocaleDateString())}</span>` : ""}</p>
      <p class="version-state" data-state="${e(state)}">${e(AppVersion.WORDS[state] || "")}</p>
      ${i.behind > 0 && (i.incoming || []).length ? `<ul class="version-incoming">${i.incoming.slice(0, 8).map(s => `<li>${e(s)}</li>`).join("")}</ul>` : ""}
      ${i.heldBack ? `<p class="version-note">This is the version from before the last update. <strong>Update now</strong> returns to the newest.</p>` : ""}
      ${i.checkedAt && !(i.behind > 0) ? `<p class="muted">No newer version in the repository.</p>` : ""}
      ${note ? `<p class="version-note">${e(note)}</p>` : ""}
      ${i.desktop ? `<p class="muted">The desktop app updates itself: File → Check for updates.</p>` : !i.mayUpdate ? `<p class="muted">Updating is done on the computer SuperSuit runs on, or by an administrator.</p>` : !i.supervised ? `<p class="muted">Started with <code>npm run start</code>, SuperSuit can restart by itself after an update. This copy was started another way, so a restart is done by hand.</p>` : ""}`;
  };
  const wrap = document.createElement("div");
  wrap.className = "version-window";
  wrap.innerHTML = draw(info);
  const can = info.mayUpdate && !info.desktop;
  const state = AppVersion.state(info, versionState.loaded);
  const actions = [];
  if (can && (state === "restart" || info.behind > 0 || info.heldBack)) actions.push({ label: info.behind > 0 || info.heldBack ? "Update now" : "Restart and reload", value: "update", variant: "primary" });
  actions.push({ label: "Reload this page", value: "reload", ...(actions.length ? {} : state === "reload" ? { variant: "primary" } : {}) });
  if (can && info.git) actions.push({ label: "Check for updates", value: "check" });
  if (can && info.canGoBack) actions.push({ label: "Go back a version", value: "back" });
  actions.push({ label: "What changed", value: "changes" });
  actions.push({ label: problems.length ? `Problems (${problems.length})` : "Problems", value: "problems" });
  actions.push({ label: "Close", value: "close" });
  const choice = await openDialog({ title: "SuperSuit version", content: wrap, actions });
  if (choice === "changes") return openWhatsNew();
  if (choice === "problems") return openProblems();
  if (choice === "reload") return reloadForNewVersion(true);
  if (choice === "update") return updateApp({ pull: info.behind > 0 || info.heldBack });
  if (choice === "back") {
    const sure = await openDialog({ title: "Go back a version", message: `SuperSuit returns to the version from before the last update (${info.before.commit}), restarts if it has to and reloads. Your matters aren't touched, and nothing is deleted: Update now brings the newest back.`, actions: [{ label: "Go back", value: "yes", variant: "primary" }, { label: "Cancel", value: "no" }] });
    return sure === "yes" ? updateApp({ back: true }) : null;
  }
  if (choice === "check") {
    notify("Looking for a newer version…");
    try {
      const checked = await versionApi("/api/version/check", {});
      versionState.info = { ...checked, mayUpdate: info.mayUpdate };
      renderVersionTag();
      if (checked.error) notify(checked.error, "error");
      return openVersionTag();
    } catch (err) { notify(err.message, "error"); }
  }
  return null;
};

/** Looks when the workspace opens, every 20 seconds while the page is in view, and when you come back to it */
window.initVersionTag = function initVersionTag() {
  if (window.IS_DEMO) return;
  checkVersionTag();
  setInterval(() => { if (!document.hidden && !versionState.updating) checkVersionTag(); }, 20000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && !versionState.updating) checkVersionTag(); });
};

// --- What changed (#1487) -------------------------------------------------------------------------------------

const WHATS_NEW_KEY = "supersuit:whats-new";

/** After the page opens: when the code is newer than last time, one quiet line with what is new */
window.checkWhatsNew = async function checkWhatsNew() {
  const info = versionState.info;
  if (window.IS_DEMO || !info || !info.version) return [];
  let entries = [];
  try { entries = (await versionApi("/api/version/changes")).entries || []; } catch { return []; }
  versionState.changelog = entries;
  let before = null;
  try { before = JSON.parse(localStorage.getItem(WHATS_NEW_KEY) || "null"); } catch {}
  const { show, keep } = WhatsNew.onOpen(entries, info, before);
  try { localStorage.setItem(WHATS_NEW_KEY, JSON.stringify(keep)); } catch {}
  const updated = !!before && (before.commit !== keep.commit || before.version !== keep.version);
  if (!updated) return [];
  versionState.changes = show;
  showUpdatedLine(info, show);
  return show;
};

/** "Updated to v1.2.0 · abc1234" with What changed, at the bottom until dismissed or 20 seconds pass */
window.showUpdatedLine = function showUpdatedLine(info, show) {
  document.getElementById("updatedLine")?.remove();
  const line = document.createElement("div");
  line.id = "updatedLine";
  line.className = "updated-line";
  line.setAttribute("role", "status");
  line.innerHTML = `<span>Updated to ${esc(AppVersion.label(info))}</span>
    ${show.length ? `<button type="button" class="btn-link" onclick="openWhatsNew(); this.closest('.updated-line').remove()">What changed (${show.length})</button>` : ""}
    <button type="button" class="btn-link updated-line-close" aria-label="Dismiss" onclick="this.closest('.updated-line').remove()">×</button>`;
  document.body.appendChild(line);
  setTimeout(() => line.remove(), 20000);
};

/** The entries from the last update, or the newest few when there was none */
window.openWhatsNew = async function openWhatsNew() {
  if (!versionState.changelog) { try { versionState.changelog = (await versionApi("/api/version/changes")).entries || []; } catch { versionState.changelog = []; } }
  const fromUpdate = (versionState.changes || []).length > 0;
  const list = fromUpdate ? versionState.changes : WhatsNew.latest(versionState.changelog);
  const wrap = document.createElement("div");
  wrap.className = "whats-new";
  wrap.innerHTML = list.length
    ? `<p class="muted">${fromUpdate ? "New since this page was last open:" : "The newest changes:"}</p>
       <ul class="whats-new-list">${list.map(e => `<li><strong>${esc(e.title)}.</strong> ${esc(e.text)}${e.section === "Fixed" ? ` <span class="muted">(fix)</span>` : ""}</li>`).join("")}</ul>`
    : `<p>Nothing to list.</p>`;
  await openDialog({ title: "What changed", content: wrap, actions: [{ label: "Close", value: "close", variant: "primary" }] });
  return list;
};
