// Function Module: backups on a schedule (#1488). A folder on this computer gets the open matter's full backup
// (the File menu's, case-backup-io.js) when one is due, and keeps the newest few. When, and which go:
// backup-schedule.js. The folder: backup-folder-server.js.

const backupApi = async (url, body) => {
  const res = await fetch(url, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "The backup folder didn't answer.");
  return data;
};

/** The matter's name as its backup files carry it */
window.backupMatterName = function backupMatterName() {
  return BackupSchedule.matterOf(CaseBackup.fileName(caseData));
};

window.loadBackupFolder = async function loadBackupFolder() {
  if (window.IS_DEMO) return null;
  try { backupFolderState.info = await backupApi("/api/backup-folder"); } catch { return backupFolderState.info; }
  renderBackupFolderLine();
  if (window.renderSaveStatus && window.caseStateLoaded) renderSaveStatus();   // the chip counts a current backup (#1498)
  return backupFolderState.info;
};

/** The File menu's line says when the last one was */
window.renderBackupFolderLine = function renderBackupFolderLine() {
  const el = document.getElementById("backupFolderDesc");
  const info = backupFolderState.info;
  if (!el) return;
  const btn = el.closest("button");
  if (btn) btn.hidden = !info || !info.allowed;
  if (!info || !info.allowed) return;
  el.textContent = info.on ? (info.missing ? "The folder can't be reached" : BackupSchedule.status(info, info.files, backupMatterName())) : "Off: keep a copy of this matter in a folder, by itself";
};

/** Makes the full backup now and writes it into the folder. quiet: no messages unless it fails. */
window.backupToFolderNow = async function backupToFolderNow({ quiet = false } = {}) {
  const info = backupFolderState.info || await loadBackupFolder();
  if (!info || !info.allowed) return { error: "Backups to a folder work only on the computer SuperSuit runs on." };
  if (!info.on) return { error: "Backups to a folder are off." };
  if (backupFolderState.running) return { error: "A backup is already being made." };
  backupFolderState.running = true;
  try {
    const built = await buildCaseBackup({ quiet: true });
    if (built.error) throw new Error(built.error);
    const res = await fetch(`/api/backup-folder/file?name=${encodeURIComponent(built.name)}`, { method: "POST", headers: { "Content-Type": "application/zip" }, body: new Blob([built.zip], { type: "application/zip" }) });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.error || "The backup couldn't be written.");
    backupFolderState.info = { ...info, ...out };
    backupFolderState.failedAt = 0;
    renderBackupFolderLine();
    if (!quiet) notify(`Backup saved in ${info.path}: the case and ${built.included} original file${built.included === 1 ? "" : "s"}.${built.failed ? ` ${built.failed} original${built.failed === 1 ? "" : "s"} couldn't be fetched and are listed as missing.` : ""}`, built.failed ? "error" : "success");
    return { saved: out.saved, size: out.size, removed: out.removed || [], originals: built.included, missing: built.failed };
  } catch (err) {
    backupFolderState.failedAt = Date.now();
    notify(`The backup to your folder didn't work: ${err.message}`, "error");
    return { error: err.message };
  } finally { backupFolderState.running = false; }
};

/** Makes one when it is due. An empty matter, or one still loading, is left alone. */
window.checkBackupDue = async function checkBackupDue() {
  if (window.IS_DEMO || !caseStateLoaded || backupFolderState.running) return false;
  const info = await loadBackupFolder();
  if (!info || !info.on || info.missing) return false;
  if (!caseHasContent()) return false;
  if (Date.now() - (backupFolderState.failedAt || 0) < 30 * 60000) return false;   // after a failure, wait before trying again
  if (!BackupSchedule.due(info, info.files, backupMatterName())) return false;
  const out = await backupToFolderNow({ quiet: true });
  return !out.error;
};

window.openBackupFolderSettings = async function openBackupFolderSettings() {
  const info = await loadBackupFolder() || {};
  if (!info.allowed) { notify("Backups to a folder are set up on the computer SuperSuit runs on, or by an administrator.", "info"); return info; }
  const e = esc;
  const mine = BackupSchedule.ofMatter(info.files, backupMatterName());
  const wrap = document.createElement("div");
  wrap.className = "backup-folder-settings";
  wrap.innerHTML = `
    <p class="field-hint">A folder on this computer gets a full backup of the open matter (the case and its original files) by itself, while SuperSuit is open. Nothing is sent anywhere. Pick a folder on another drive, or one your own backup program already copies, and a bad day for this computer isn't a bad day for your records.</p>
    <label class="field-label">Folder
      <input type="text" class="field-input" name="path" value="${e(info.path || info.suggested || "")}" spellcheck="false" autocomplete="off"></label>
    <div class="backup-folder-row">
      <label class="field-label">How often
        <select class="field-input" name="every">${Object.keys(BackupSchedule.EVERY).map(k => `<option value="${k}"${info.every === k ? " selected" : ""}>${e(BackupSchedule.LABELS[k])}</option>`).join("")}</select></label>
      <label class="field-label">Keep the newest
        <input type="number" class="field-input" name="keep" min="${BackupSchedule.KEEP.min}" max="${BackupSchedule.KEEP.max}" value="${e(info.keep || BackupSchedule.KEEP.default)}"></label>
    </div>
    ${info.on ? `<p class="backup-folder-status">${e(info.missing ? "The folder can't be reached. Is the drive connected?" : BackupSchedule.status(info, info.files, backupMatterName()))}</p>` : ""}
    ${mine.length ? `<ul class="backup-folder-list">${mine.slice(0, 8).map(f => `<li>${e(f.name)} <span class="muted">${e(BackupSchedule.ago(f.modified))}, ${e((f.size / 1048576).toFixed(1))} MB</span></li>`).join("")}</ul><p class="muted">To open one: File → Open a backup, on any copy of SuperSuit.</p>` : ""}`;
  const actions = [{ label: info.on ? "Save" : "Turn it on", value: "on", variant: "primary" }];
  if (info.on) actions.push({ label: "Back up now", value: "now" }, { label: "Turn it off", value: "off" });
  actions.push({ label: "Cancel", value: "cancel" });
  const choice = await openDialog({ title: "Backups to a folder", content: wrap, actions });
  if (choice === "now") return backupToFolderNow();
  if (choice !== "on" && choice !== "off") return info;
  try {
    backupFolderState.info = await backupApi("/api/backup-folder", choice === "off" ? { on: false } : { on: true, path: wrap.querySelector('[name="path"]').value.trim(), every: wrap.querySelector('[name="every"]').value, keep: Number(wrap.querySelector('[name="keep"]').value) });
    notify(choice === "off" ? "Backups to a folder are off. The folder and its backups are left as they are." : `Backing up to ${backupFolderState.info.path}`, "success");
  } catch (err) { notify(err.message, "error"); return info; }
  renderBackupFolderLine();
  if (choice === "on") checkBackupDue();
  return backupFolderState.info;
};

/** A minute after the workspace opens, then every ten minutes */
window.initBackupFolder = function initBackupFolder() {
  if (window.IS_DEMO) return;
  loadBackupFolder();
  setTimeout(checkBackupDue, 60000);
  setInterval(checkBackupDue, 10 * 60000);
};
