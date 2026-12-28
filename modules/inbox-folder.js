// Shared Module: the inbox folder (#1481), a folder on the computer whose new files are offered to the matter (a
// scanner's output, downloads). Pure: which files in a folder listing are taken, which wait, and which are left with
// a reason. Used by the server (inbox-folder-server.js), the page (inbox-folder-panel.js) and the tests.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.InboxFolder = factory();
})(typeof self !== "undefined" ? self : this, function () {
  // What the upload reads, with the type the file is sent as
  const TYPES = {
    pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", txt: "text/plain", md: "text/markdown", csv: "text/csv",
    eml: "message/rfc822", msg: "application/vnd.ms-outlook", html: "text/html", htm: "text/html",
    mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", ogg: "audio/ogg", mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm"
  };
  const MAX_BYTES = 100 * 1024 * 1024;
  const MAX_FILES = 50;        // offered at a time; the rest are offered after these are added
  const SETTLE_MS = 5000;      // a file changed more recently than this may still be being written
  const ADDED = "Added";       // the folder inside the inbox that added files are moved to
  const DEFAULT_NAME = "SuperSuit Inbox";

  const ext = name => { const m = /\.([a-z0-9]+)$/i.exec(String(name || "")); return m ? m[1].toLowerCase() : ""; };
  const typeOf = name => TYPES[ext(name)] || "";

  /**
   * entries: [{ name, size, modified (ms), dir? }] straight from the folder → { files, waiting, skipped }.
   * files are oldest first, so a stack of scans comes in the order it was scanned.
   */
  function pick(entries, now = Date.now()) {
    const files = [], waiting = [], skipped = [];
    const list = (entries || []).filter(e => e && e.name && !e.dir).sort((a, b) => (a.modified || 0) - (b.modified || 0) || String(a.name).localeCompare(String(b.name)));
    for (const e of list) {
      const name = String(e.name);
      if (name.startsWith(".") || name.startsWith("~$") || /\.(tmp|part|crdownload|download)$/i.test(name)) continue;   // hidden, or a download in progress
      if (!typeOf(name)) { skipped.push({ name, why: `The upload doesn't read .${ext(name) || "(no extension)"} files.` }); continue; }
      if (!e.size) { waiting.push({ name, why: "Empty so far." }); continue; }
      if (e.size > MAX_BYTES) { skipped.push({ name, why: `Larger than ${MAX_BYTES / 1024 / 1024} MB: drop it on the page instead.` }); continue; }
      if (now - (e.modified || 0) < SETTLE_MS) { waiting.push({ name, why: "Still being written." }); continue; }
      if (files.length >= MAX_FILES) { waiting.push({ name, why: `After the first ${MAX_FILES} are added.` }); continue; }
      files.push({ name, size: e.size, modified: e.modified || 0, type: typeOf(name) });
    }
    return { files, waiting, skipped };
  }

  /** "3 new files in your inbox folder" */
  function summary(n) {
    return n === 1 ? "1 new file in your inbox folder" : `${n} new files in your inbox folder`;
  }

  /** A name in a folder that isn't taken: "scan.pdf", then "scan (2).pdf". taken: names already there. */
  function freeName(name, taken) {
    const has = new Set((taken || []).map(t => String(t).toLowerCase()));
    const m = /^(.*?)(\.[^.]*)?$/.exec(String(name));
    for (let n = 1; n < 10000; n++) {
      const tryName = n === 1 ? String(name) : `${m[1]} (${n})${m[2] || ""}`;
      if (!has.has(tryName.toLowerCase())) return tryName;
    }
    return `${m[1]} ${Date.now()}${m[2] || ""}`;
  }

  return { TYPES, MAX_BYTES, MAX_FILES, SETTLE_MS, ADDED, DEFAULT_NAME, typeOf, pick, summary, freeName };
});
