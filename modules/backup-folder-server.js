// Backups on a schedule, the server's side (#1488). Server-only CommonJS, mounted by server.js.
//
// A folder on this computer, one per person, that the open page writes the matter's full backup into when one is
// due, keeping the newest few of each matter. The page builds the backup (the same file as the File menu's); the
// server only writes it and removes the oldest. Only for a request from this computer, or an administrator.
const fs = require('fs');
const os = require('os');
const path = require('path');
const BackupSchedule = require('./backup-schedule');

const expand = p => path.resolve(String(p).startsWith('~') ? path.join(os.homedir(), String(p).slice(1)) : String(p));
const hidden = p => p.split(/[\\/]/).some(part => part.startsWith('.') && part !== '.' && part !== '..');
const suggested = () => {
  const docs = path.join(os.homedir(), 'Documents');
  return path.join(fs.existsSync(docs) ? docs : os.homedir(), BackupSchedule.DEFAULT_NAME);
};

/** The backups in the folder; null when it can't be read */
function listing(folder) {
  let names = [];
  try { names = fs.readdirSync(folder); } catch { return null; }
  const out = [];
  for (const name of names) {
    if (!BackupSchedule.allowed(name)) continue;
    try { const st = fs.statSync(path.join(folder, name)); if (st.isFile()) out.push({ name, size: st.size, modified: st.mtimeMs }); } catch {}
  }
  return out.sort((a, b) => b.modified - a.modified);
}

/** d: { db, dbRun, dbGet, requireAuth, json, mayUseLocal(req) } */
function mount(app, d) {
  const { dbRun, dbGet, requireAuth, json } = d;
  d.db.run(`CREATE TABLE IF NOT EXISTS backup_folders (user_id INTEGER PRIMARY KEY, path TEXT NOT NULL, every TEXT NOT NULL DEFAULT 'daily', keep INTEGER NOT NULL DEFAULT 7, enabled INTEGER NOT NULL DEFAULT 1)`);
  const local = (req, res, next) => d.mayUseLocal(req) ? next() : res.json({ allowed: false, on: false });
  const row = req => dbGet(`SELECT * FROM backup_folders WHERE user_id = ?`, [req.user.id]);

  const describe = r => {
    if (!r || !r.enabled) return { allowed: true, on: false, path: r ? r.path : '', every: r ? r.every : 'daily', keep: r ? r.keep : BackupSchedule.KEEP.default, suggested: suggested(), files: [] };
    const files = listing(r.path);
    return { allowed: true, on: true, path: r.path, every: r.every, keep: r.keep, ...(files ? { files } : { missing: true, files: [] }) };
  };

  app.get('/api/backup-folder', requireAuth, local, async (req, res) => res.json(describe(await row(req))));

  app.post('/api/backup-folder', requireAuth, json, local, async (req, res) => {
    const body = req.body || {};
    const now = await row(req);
    if (body.on === false) {
      if (now) await dbRun(`UPDATE backup_folders SET enabled = 0 WHERE user_id = ?`, [req.user.id]);
      return res.json(describe(await row(req)));
    }
    const folder = expand(String(body.path || (now && now.path) || suggested()).trim());
    if (hidden(folder)) return res.status(400).json({ error: "A hidden folder (a name that starts with a dot) can't hold the backups." });
    if (folder === path.parse(folder).root || folder === os.homedir()) return res.status(400).json({ error: 'Pick a folder of its own for the backups, not your whole home folder or drive.' });
    try { fs.mkdirSync(folder, { recursive: true }); } catch (err) { return res.status(400).json({ error: `Couldn't make that folder: ${err.code || err.message}` }); }
    const every = BackupSchedule.EVERY[body.every] ? body.every : (now ? now.every : 'daily');
    const keep = BackupSchedule.keep({ keep: body.keep == null ? (now ? now.keep : undefined) : body.keep });
    await dbRun(`INSERT INTO backup_folders (user_id, path, every, keep, enabled) VALUES (?, ?, ?, ?, 1) ON CONFLICT(user_id) DO UPDATE SET path = excluded.path, every = excluded.every, keep = excluded.keep, enabled = 1`, [req.user.id, folder, every, keep]);
    res.json(describe(await row(req)));
  });

  // One backup, sent as the request's body: written beside its final name first, so a backup cut short never
  // replaces a whole one. Then this matter's oldest, beyond the number kept, are removed.
  app.post('/api/backup-folder/file', requireAuth, local, async (req, res) => {
    const name = path.basename(String(req.query.name || ''));
    const r = await row(req);
    if (!r || !r.enabled) return res.status(400).json({ error: 'Backups to a folder are off.' });
    if (!BackupSchedule.allowed(name)) return res.status(400).json({ error: "That isn't a backup's name." });
    try { fs.mkdirSync(r.path, { recursive: true }); } catch (err) { return res.status(500).json({ error: `Couldn't reach the backup folder: ${err.code || err.message}` }); }
    const part = path.join(r.path, `.${name}.part`);
    const out = fs.createWriteStream(part);
    let failed = false;
    const fail = err => { if (failed) return; failed = true; out.destroy(); try { fs.rmSync(part, { force: true }); } catch { fs.rm(part, { force: true }, () => {}); } if (!res.headersSent) res.status(500).json({ error: `Couldn't write the backup: ${(err && (err.code || err.message)) || 'the upload stopped'}` }); };
    req.on('aborted', () => fail());
    req.on('error', fail);
    out.on('error', fail);
    out.on('finish', () => {
      if (failed) return;
      let size = 0;
      try { size = fs.statSync(part).size; } catch {}
      if (size < 22) return fail(new Error('the file was empty'));   // smaller than an empty zip
      try { fs.renameSync(part, path.join(r.path, name)); } catch (err) { return fail(err); }
      const removed = [];
      for (const old of BackupSchedule.prune(listing(r.path) || [], BackupSchedule.matterOf(name), r)) {
        try { fs.rmSync(path.join(r.path, old)); removed.push(old); } catch {}
      }
      res.json({ saved: name, size, removed, ...describe(r) });
    });
    req.pipe(out);
  });
}

module.exports = { mount, listing };
