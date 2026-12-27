// The inbox folder's server side (#1481). Server-only CommonJS, mounted by server.js.
//
// A folder on this computer, one per person, whose new files the workspace offers to the matter. The page asks what
// is in it, fetches each file and puts it through the same upload as a dropped file, then tells the server, which
// moves the file into the folder's "Added" folder. Nothing is deleted. Only for a request from this computer, or an
// administrator: the folder is on the computer SuperSuit runs on.
const fs = require('fs');
const os = require('os');
const path = require('path');
const InboxFolder = require('./inbox-folder');

const expand = p => path.resolve(String(p).startsWith('~') ? path.join(os.homedir(), String(p).slice(1)) : String(p));
const hidden = p => p.split(/[\\/]/).some(part => part.startsWith('.') && part !== '.' && part !== '..');
const suggested = () => {
  const docs = path.join(os.homedir(), 'Documents');
  return path.join(fs.existsSync(docs) ? docs : os.homedir(), InboxFolder.DEFAULT_NAME);
};

/** The folder's listing as InboxFolder.pick takes it; [] when it can't be read */
function entries(folder) {
  let names = [];
  try { names = fs.readdirSync(folder); } catch { return null; }
  const out = [];
  for (const name of names) {
    try {
      const st = fs.statSync(path.join(folder, name));
      out.push({ name, size: st.size, modified: st.mtimeMs, dir: !st.isFile() });
    } catch {}
  }
  return out;
}

/** d: { db, dbRun, dbGet, requireAuth, json, mayUseLocal(req) } */
function mount(app, d) {
  const { dbRun, dbGet, requireAuth, json } = d;
  d.db.run(`CREATE TABLE IF NOT EXISTS inbox_folders (user_id INTEGER PRIMARY KEY, path TEXT NOT NULL, auto INTEGER NOT NULL DEFAULT 0, enabled INTEGER NOT NULL DEFAULT 1)`);
  const local = (req, res, next) => d.mayUseLocal(req) ? next() : res.json({ allowed: false, on: false });
  const row = req => dbGet(`SELECT * FROM inbox_folders WHERE user_id = ?`, [req.user.id]);

  const describe = r => {
    if (!r || !r.enabled) return { allowed: true, on: false, path: r ? r.path : '', suggested: suggested() };
    const list = entries(r.path);
    if (!list) return { allowed: true, on: true, path: r.path, auto: !!r.auto, missing: true, files: [], waiting: [], skipped: [] };
    return { allowed: true, on: true, path: r.path, auto: !!r.auto, added: path.join(r.path, InboxFolder.ADDED), ...InboxFolder.pick(list) };
  };

  app.get('/api/inbox-folder', requireAuth, local, async (req, res) => res.json(describe(await row(req))));

  // Turn it on (making the folder), change the folder or the "by themselves" switch, or turn it off
  app.post('/api/inbox-folder', requireAuth, json, local, async (req, res) => {
    const body = req.body || {};
    const now = await row(req);
    if (body.on === false) {
      if (now) await dbRun(`UPDATE inbox_folders SET enabled = 0 WHERE user_id = ?`, [req.user.id]);
      return res.json(describe(await row(req)));
    }
    const raw = String(body.path || (now && now.path) || suggested()).trim();
    const folder = expand(raw);
    if (hidden(folder)) return res.status(400).json({ error: "A hidden folder (a name that starts with a dot) can't be the inbox." });
    if (folder === path.parse(folder).root || folder === os.homedir()) return res.status(400).json({ error: 'Pick a folder of its own for the inbox, not your whole home folder or drive.' });
    try { fs.mkdirSync(folder, { recursive: true }); } catch (err) { return res.status(400).json({ error: `Couldn't make that folder: ${err.code || err.message}` }); }
    const auto = body.auto == null ? (now ? now.auto : 0) : (body.auto ? 1 : 0);
    await dbRun(`INSERT INTO inbox_folders (user_id, path, auto, enabled) VALUES (?, ?, ?, 1) ON CONFLICT(user_id) DO UPDATE SET path = excluded.path, auto = excluded.auto, enabled = 1`, [req.user.id, folder, auto]);
    res.json(describe(await row(req)));
  });

  // One file, by its name in the folder: only a name the listing offers is sent
  const offered = async (req, name) => {
    const r = await row(req);
    if (!r || !r.enabled) return null;
    const list = entries(r.path) || [];
    const ok = list.some(e => e.name === name && !e.dir) && InboxFolder.typeOf(name) && !String(name).startsWith('.');
    return ok ? { folder: r.path, name } : null;
  };

  app.get('/api/inbox-folder/file', requireAuth, local, async (req, res) => {
    const name = path.basename(String(req.query.name || ''));
    const hit = name && await offered(req, name);
    if (!hit) return res.status(404).json({ error: 'That file is no longer in the inbox folder.' });
    res.type(InboxFolder.typeOf(hit.name));
    fs.createReadStream(path.join(hit.folder, hit.name)).on('error', () => res.status(404).end()).pipe(res);
  });

  // After the page has added them: move each into Added, under a name that isn't taken there
  app.post('/api/inbox-folder/added', requireAuth, json, local, async (req, res) => {
    const names = (Array.isArray((req.body || {}).names) ? req.body.names : []).slice(0, 200).map(n => path.basename(String(n)));
    const r = await row(req);
    if (!r || !r.enabled) return res.status(400).json({ error: 'The inbox folder is off.' });
    const to = path.join(r.path, InboxFolder.ADDED);
    try { fs.mkdirSync(to, { recursive: true }); } catch (err) { return res.status(500).json({ error: `Couldn't make the Added folder: ${err.code || err.message}` }); }
    const moved = [], left = [];
    for (const name of names) {
      const hit = await offered(req, name);
      if (!hit) { left.push(name); continue; }
      let taken = [];
      try { taken = fs.readdirSync(to); } catch {}
      try { fs.renameSync(path.join(r.path, name), path.join(to, InboxFolder.freeName(name, taken))); moved.push(name); } catch { left.push(name); }
    }
    res.json({ moved, left, ...describe(r) });
  });
}

module.exports = { mount, entries, suggested };
