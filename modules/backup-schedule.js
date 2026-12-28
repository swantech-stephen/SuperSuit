// Backups on a schedule (#1488): when the open matter's full backup is due, which old ones go, and the words for
// how long ago the last one was. The backup itself is the File menu's full backup (case-backup.js); the folder is
// on the computer SuperSuit runs on (backup-folder-server.js). Pure: shared with Node (the server and tests).
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.BackupSchedule = factory();
})(typeof self !== "undefined" ? self : this, function () {
  const DAY = 86400000;
  const EVERY = { daily: DAY, weekly: 7 * DAY };
  const LABELS = { daily: "Every day", weekly: "Every week" };
  const KEEP = { min: 1, max: 60, default: 7 };
  const DEFAULT_NAME = "SuperSuit backups";
  const SUFFIX = ".opencase.zip";

  const every = s => EVERY[s && s.every] || EVERY.daily;
  const keep = s => Math.min(KEEP.max, Math.max(KEEP.min, Math.round(Number(s && s.keep)) || KEEP.default));

  /** "Stone_v_Harbor-backup-2026-12-27.opencase.zip" → "Stone_v_Harbor": the matter a backup file is of */
  function matterOf(name) {
    const m = String(name || "").match(/^(.+)-backup-\d{4}-\d{2}-\d{2}\.opencase\.zip$/);
    return m ? m[1] : "";
  }
  /** A name this folder may hold: a backup's own, with no folders in it */
  const allowed = name => !!matterOf(name) && !/[\\/]/.test(name) && !String(name).startsWith(".") && String(name).length <= 120;

  /** files: [{ name, size, modified }] → this matter's backups, newest first */
  function ofMatter(files, matter) {
    return (files || []).filter(f => matterOf(f.name) === matter).sort((a, b) => b.modified - a.modified);
  }
  const lastAt = (files, matter) => (ofMatter(files, matter)[0] || {}).modified || 0;

  /** Due when on and the newest backup of this matter is older than the interval (or there is none) */
  function due(settings, files, matter, now = Date.now()) {
    if (!settings || !settings.on || !matter) return false;
    return now - lastAt(files, matter) >= every(settings);
  }
  /** Said plainly when the last one is more than twice the interval old */
  function overdue(settings, files, matter, now = Date.now()) {
    if (!settings || !settings.on || !matter) return false;
    const last = lastAt(files, matter);
    return !!last && now - last > 2 * every(settings);
  }
  /** The names to remove after a new backup: this matter's, beyond the number kept. Other matters' are left. */
  function prune(files, matter, settings) {
    return ofMatter(files, matter).slice(keep(settings)).map(f => f.name);
  }

  function ago(at, now = Date.now()) {
    if (!at) return "never";
    const mins = Math.max(0, Math.round((now - at) / 60000));
    if (mins < 2) return "just now";
    if (mins < 90) return `${mins} minutes ago`;
    const hours = Math.round(mins / 60);
    if (hours < 36) return `${hours} hours ago`;
    return `${Math.round(hours / 24)} days ago`;
  }
  /** One line for the settings window and the agent */
  function status(settings, files, matter, now = Date.now()) {
    if (!settings || !settings.on) return "Backups to a folder are off.";
    const last = lastAt(files, matter);
    const n = ofMatter(files, matter).length;
    if (!last) return "No backup of this matter in the folder yet.";
    return `Last backup of this matter: ${ago(last, now)} (${n} kept).${overdue(settings, files, matter, now) ? " That is longer than it should be: SuperSuit has to be open for a backup to be made." : ""}`;
  }

  return { DAY, EVERY, LABELS, KEEP, DEFAULT_NAME, SUFFIX, every, keep, matterOf, allowed, ofMatter, lastAt, due, overdue, prune, ago, status };
});
