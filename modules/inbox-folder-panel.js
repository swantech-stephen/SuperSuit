// Function Module: the inbox folder in the Documents panel (#1481). A folder on this computer (a scanner's output,
// downloads) whose new files are offered under the drop zone. Add them puts each through the same upload as a
// dropped file (handleFiles), then the server moves it into the folder's Added folder. Wording and which files are
// taken: inbox-folder.js. The server's side: inbox-folder-server.js.

const inboxApi = async (url, body) => {
  const res = await fetch(url, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "The inbox folder didn't answer.");
  return data;
};

/** Asks the server what is in the folder and redraws the line under the drop zone. Quiet when there is no server. */
window.checkInboxFolder = async function checkInboxFolder() {
  if (window.IS_DEMO || inboxFolderState.adding) return inboxFolderState.info;
  try { inboxFolderState.info = await inboxApi("/api/inbox-folder"); } catch { inboxFolderState.info = null; }
  renderInboxFolder();
  const info = inboxFolderState.info;
  if (info && info.on && info.auto && (info.files || []).length) return addInboxFolderFiles();
  return info;
};

/** The same look, without adding anything by itself (the assistant asks first) */
window.checkInboxFolderQuiet = async function checkInboxFolderQuiet() {
  if (window.IS_DEMO) return null;
  try { inboxFolderState.info = await inboxApi("/api/inbox-folder"); } catch { inboxFolderState.info = null; }
  renderInboxFolder();
  return inboxFolderState.info;
};

window.renderInboxFolder = function renderInboxFolder() {
  const box = document.getElementById("inboxFolder");
  if (!box) return;
  const info = inboxFolderState.info;
  box.hidden = !info || !info.allowed;
  if (box.hidden) return;
  const e = esc;
  if (!info.on) {
    box.innerHTML = `<button type="button" class="btn-link" onclick="openInboxFolderSettings()">Set up an inbox folder</button> <span class="muted">for a scanner or downloads</span>`;
    return;
  }
  const files = info.files || [], waiting = info.waiting || [], skipped = info.skipped || [];
  const names = files.slice(0, 4).map(f => e(f.name)).join(", ") + (files.length > 4 ? `, and ${files.length - 4} more` : "");
  box.innerHTML = `
    ${info.missing ? `<p class="inbox-folder-line inbox-folder-warn">The inbox folder isn't there any more.</p>` : ""}
    ${files.length ? `<p class="inbox-folder-line"><strong>${e(InboxFolder.summary(files.length))}</strong>
      <button type="button" class="btn btn-small btn-primary" id="inboxFolderAdd" onclick="addInboxFolderFiles()"${inboxFolderState.adding ? " disabled" : ""}>${inboxFolderState.adding ? "Adding…" : "Add them"}</button></p>
      <p class="inbox-folder-names muted">${names}</p>` : `<p class="inbox-folder-line muted">Inbox folder: nothing new.</p>`}
    ${waiting.length ? `<p class="inbox-folder-names muted">Waiting: ${waiting.map(w => `${e(w.name)} (${e(w.why.replace(/\.$/, "").toLowerCase())})`).join(", ")}</p>` : ""}
    ${skipped.length ? `<details class="inbox-folder-skipped"><summary>${skipped.length} left in the folder</summary>${skipped.map(s => `<p class="muted">${e(s.name)}: ${e(s.why)}</p>`).join("")}</details>` : ""}
    <p class="inbox-folder-foot"><button type="button" class="btn-link" onclick="checkInboxFolder()">Look again</button> · <button type="button" class="btn-link" onclick="openInboxFolderSettings()">Folder settings</button></p>`;
};

/** Adds what the folder offers, one file at a time, oldest first. Returns { added, left } (names). */
window.addInboxFolderFiles = async function addInboxFolderFiles() {
  const info = inboxFolderState.info;
  const files = (info && info.on && info.files) || [];
  if (!files.length || inboxFolderState.adding) return { added: [], left: [] };
  inboxFolderState.adding = true;
  renderInboxFolder();
  const added = [], left = [];
  try {
    for (const f of files) {
      try {
        const res = await fetch(`/api/inbox-folder/file?name=${encodeURIComponent(f.name)}`);
        if (!res.ok) throw new Error("gone");
        const blob = await res.blob();
        await handleFiles([new File([blob], f.name, { type: f.type, lastModified: f.modified || Date.now() })], "exhibits");
        added.push(f.name);
      } catch { left.push(f.name); }
    }
    if (added.length) {
      saveCaseState();
      const out = await inboxApi("/api/inbox-folder/added", { names: added }).catch(() => null);
      if (out) inboxFolderState.info = out;
      notify(`Added ${added.length === 1 ? `"${added[0]}"` : `${added.length} files`} from the inbox folder${out && out.left && out.left.length ? "; some couldn't be moved to Added, so they may be offered again" : ". The files are now in its Added folder"}.`, "success");
    }
    if (left.length) notify(`Couldn't read ${left.length === 1 ? `"${left[0]}"` : `${left.length} files`} from the inbox folder. They are still there.`, "error");
  } finally {
    inboxFolderState.adding = false;
    renderInboxFolder();
  }
  return { added, left };
};

/** Turn the folder on or off, change where it is, or have new files added by themselves */
window.openInboxFolderSettings = async function openInboxFolderSettings() {
  const info = inboxFolderState.info || {};
  const e = esc;
  const wrap = document.createElement("div");
  wrap.className = "inbox-folder-settings";
  wrap.innerHTML = `
    <p class="field-hint">A folder on this computer. Point your scanner at it, or save downloads there: new files are offered in the Documents panel while SuperSuit is open. A file you add is moved into the folder's <strong>${e(InboxFolder.ADDED)}</strong> folder; nothing is deleted.</p>
    <label class="field-label">Folder
      <input type="text" class="field-input" name="path" value="${e(info.path || info.suggested || "")}" spellcheck="false" autocomplete="off"></label>
    <label class="check-row"><input type="checkbox" name="auto"${info.auto ? " checked" : ""}> Add new files by themselves, without asking</label>`;
  const actions = [{ label: info.on ? "Save" : "Turn it on", value: "on", variant: "primary" }];
  if (info.on) actions.push({ label: "Turn it off", value: "off" });
  actions.push({ label: "Cancel", value: "cancel" });
  const choice = await openDialog({ title: "Inbox folder", content: wrap, actions });
  if (choice !== "on" && choice !== "off") return info;
  try {
    inboxFolderState.info = await inboxApi("/api/inbox-folder", choice === "off" ? { on: false } : { on: true, path: wrap.querySelector('[name="path"]').value.trim(), auto: wrap.querySelector('[name="auto"]').checked });
    notify(choice === "off" ? "The inbox folder is off. The folder and its files are left as they are." : `Watching ${inboxFolderState.info.path}`, "success");
  } catch (err) { notify(err.message, "error"); }
  renderInboxFolder();
  if (inboxFolderState.info && inboxFolderState.info.auto) checkInboxFolder();
  return inboxFolderState.info;
};

/** Looks when the workspace opens, every 20 seconds while the page is in view, and when you come back to it */
window.initInboxFolder = function initInboxFolder() {
  if (window.IS_DEMO) return;
  checkInboxFolder();
  setInterval(() => { if (!document.hidden && inboxFolderState.info && inboxFolderState.info.on) checkInboxFolder(); }, 20000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && inboxFolderState.info && inboxFolderState.info.on) checkInboxFolder(); });
};
