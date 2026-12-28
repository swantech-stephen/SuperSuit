// The version tag's and update in place's server side (#1484). Server-only CommonJS, mounted by server.js.
//
// Says which version and commit is running and whether the code on disk is newer than what the server or a page
// has loaded; checks the repository for newer commits; and updates: a fast-forward pull, a restart when server
// code changed (under the supervisor, modules/supervisor.js), and a reload of the open pages. Only for a request
// from this computer or an administrator. The desktop app has its own updater and is left to it.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const AppVersion = require('./app-version');

const defaultGit = (args, cwd, timeout = 120000) => new Promise(resolve => {
  require('child_process').execFile('git', args, { cwd, timeout, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
    (err, stdout, stderr) => resolve({ ok: !err, out: String(stdout || '').trim(), err: String(stderr || (err && err.message) || '').trim() }));
});

/**
 * opts: root (the app's folder), dataDir, version, supervised, desktop, exit(code), git(args, cwd), now(),
 * loaded() → the files this process has loaded (defaults to require.cache under root)
 */
function create(opts = {}) {
  const root = opts.root || path.join(__dirname, '..');
  const dataDir = opts.dataDir || path.join(process.cwd(), 'data');
  const git = opts.git || defaultGit;
  const now = opts.now || (() => Date.now());
  const exit = opts.exit || (code => process.exit(code));
  const supervised = opts.supervised == null ? process.env.SUPERSUIT_SUPERVISED === '1' : !!opts.supervised;
  const desktop = opts.desktop == null ? process.env.SUPERSUIT_DESKTOP === '1' : !!opts.desktop;
  const boot = crypto.randomBytes(6).toString('hex');
  const startedAt = now();
  const reloadFile = path.join(dataDir, 'page-reload');
  let reloadAt = 0;
  try { reloadAt = Number(fs.readFileSync(reloadFile, 'utf8')) || 0; } catch {}
  // Go back (#1489): the commit and branch an update came from, kept so the person can return to it
  const HELD = 'supersuit-before-update';
  const beforeFile = path.join(dataDir, 'update-before');
  let before = null;
  try { before = JSON.parse(fs.readFileSync(beforeFile, 'utf8')); } catch {}
  const keepBefore = b => { before = b; try { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(beforeFile, JSON.stringify(b)); } catch {} };
  /** The tracked files with changes of the person's own, which is why git won't move: "server.js, modules/a.js and 3 more" */
  const localChanges = async () => {
    const st = await git(['status', '--porcelain', '--untracked-files=no'], root, 10000);
    const files = st.ok && st.out ? st.out.split('\n').map(l => l.trim().replace(/^\S+\s+/, '')).filter(Boolean) : [];
    return files.length ? `${files.slice(0, 4).join(', ')}${files.length > 4 ? ` and ${files.length - 4} more` : ''}` : '';
  };
  let repo = { git: false, commit: '', branch: '', commitDate: '' };
  let behind = null, checkedAt = 0, incoming = [];
  let scan = { at: 0, assetsAt: 0, serverStale: false };

  const readRepo = async () => {
    const head = await git(['rev-parse', '--short', 'HEAD'], root, 10000);
    if (!head.ok) { repo = { git: false, commit: '', branch: '', commitDate: '' }; return repo; }
    const [branch, date] = await Promise.all([git(['rev-parse', '--abbrev-ref', 'HEAD'], root, 10000), git(['log', '-1', '--format=%cI'], root, 10000)]);
    repo = { git: true, commit: head.out, branch: branch.ok ? branch.out : '', commitDate: date.ok ? date.out : '' };
    return repo;
  };
  const ready = readRepo();

  // The newest change among the page's files, and whether a file this process loaded has changed since it started
  const newest = (dir, depth = 0) => {
    let max = 0;
    let names = [];
    try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch { return 0; }
    for (const d of names) {
      if (d.name.startsWith('.') || d.name === 'node_modules') continue;
      const full = path.join(dir, d.name);
      if (d.isDirectory()) { if (depth < 1) max = Math.max(max, newest(full, depth + 1)); continue; }
      try { max = Math.max(max, fs.statSync(full).mtimeMs); } catch {}
    }
    return max;
  };
  const loadedFiles = opts.loaded || (() => Object.keys(require.cache).filter(f => f.startsWith(root + path.sep) && !f.includes(`${path.sep}node_modules${path.sep}`)));
  const look = () => {
    if (now() - scan.at < 3000) return scan;
    let assetsAt = Math.max(newest(path.join(root, 'modules')), newest(path.join(root, 'styles')));
    for (const f of ['opencase.html', 'main.js', 'style.css']) { try { assetsAt = Math.max(assetsAt, fs.statSync(path.join(root, f)).mtimeMs); } catch {} }
    let serverStale = false;
    for (const f of loadedFiles()) { try { if (fs.statSync(f).mtimeMs > startedAt) { serverStale = true; break; } } catch {} }
    scan = { at: now(), assetsAt: Math.round(assetsAt), serverStale };
    return scan;
  };

  const info = () => {
    const s = look();
    return { version: opts.version || '', ...repo, boot, startedAt, reloadAt, assetsAt: s.assetsAt, serverStale: s.serverStale,
      behind, checkedAt, incoming, supervised, desktop,
      // heldBack: on the version before the last update. canGoBack: there is one to return to.
      heldBack: repo.branch === HELD,
      canGoBack: !!(before && before.commit && repo.branch !== HELD && !String(before.commit).startsWith(repo.commit || '-')),
      ...(before && before.commit ? { before: { commit: String(before.commit).slice(0, 7), at: before.at || 0 } } : {}) };
  };

  /** Asks the repository whether there are newer commits (needs the network, so only when asked) */
  async function check() {
    await ready;
    if (desktop) return { ...info(), error: 'The desktop app checks for updates itself: File → Check for updates.' };
    if (!repo.git) return { ...info(), error: "This copy isn't a git checkout, so it can't look for newer commits. Download the new version and start it instead." };
    const fetched = await git(['fetch', '--quiet'], root);
    if (!fetched.ok) return { ...info(), error: `Couldn't reach the repository: ${fetched.err.split('\n')[0] || 'no answer'}` };
    const held = repo.branch === HELD && before && before.branch;
    const up = held ? `${before.branch}@{u}` : '@{u}';
    const count = await git(['rev-list', '--count', `HEAD..${up}`], root, 10000);
    if (!count.ok) return { ...info(), error: `This branch (${repo.branch}) doesn't follow one in the repository, so there is nothing to compare it with.` };
    behind = Number(count.out) || 0;
    checkedAt = now();
    const log = behind ? await git(['log', '--format=%s', '-n', '12', `HEAD..${up}`], root, 10000) : { ok: true, out: '' };
    incoming = log.ok && log.out ? log.out.split('\n') : [];
    return info();
  }

  /**
   * want: { pull (download newer commits first), restart (true, false or "auto"), reload (open pages reload; default true) }
   * Answers before the server exits; the supervisor starts it again.
   */
  async function update(want = {}) {
    await ready;
    if (desktop) return { error: 'The desktop app updates itself: File → Check for updates.' };
    const out = { reload: want.reload !== false };
    let changed = [];
    const head = async () => (await git(['rev-parse', 'HEAD'], root, 10000)).out;
    const namesBetween = async (a, b) => { const n = await git(['diff', '--name-only', a, b], root, 20000); return n.ok && n.out ? n.out.split('\n') : ['server.js']; };
    const why = async err => { const mine = await localChanges(); return mine ? `changes made on this computer are in the way (${mine}). Save them elsewhere or undo them, then try again.` : (err.split('\n').filter(Boolean).slice(-1)[0] || 'git refused'); };
    if (want.back) {
      // Go back (#1489): the commit the last update came from, on a branch of its own. Nothing is thrown away:
      // the branch it left stays where it is, and Update now returns to it.
      if (!repo.git) return { error: "This copy isn't a git checkout, so there is no earlier version to go back to." };
      if (!before || !before.commit) return { error: 'No update has been made from here, so there is no version before it to go back to.' };
      if (repo.branch === HELD) return { error: 'This is already the version from before the update. Update now returns to the newest.' };
      const from = await head();
      const moved = await git(['checkout', '--quiet', '-B', HELD, before.commit], root, 60000);
      if (!moved.ok) return { error: `Going back didn't work, and nothing was changed: ${await why(moved.err)}` };
      changed = await namesBetween(from, before.commit);
      out.back = { from: from.slice(0, 7), to: String(before.commit).slice(0, 7) };
      behind = null; incoming = [];
      await readRepo();
    } else if (want.pull) {
      if (!repo.git) return { error: "This copy isn't a git checkout, so there is nothing to pull." };
      const from = await head();
      const fromBranch = repo.branch;
      if (repo.branch === HELD && before && before.branch) {
        const home = await git(['checkout', '--quiet', before.branch], root, 60000);
        if (!home.ok) return { error: `Couldn't return to ${before.branch}, and nothing was changed: ${await why(home.err)}` };
      }
      const pulled = await git(['pull', '--ff-only', '--quiet'], root);
      if (!pulled.ok) {
        const reason = await why(pulled.err);
        if (fromBranch === HELD) await git(['checkout', '--quiet', HELD], root, 60000);
        return { error: `The pull didn't go through, and nothing was changed: ${reason}` };
      }
      const after = await head();
      if (from !== after) changed = await namesBetween(from, after);
      const count = from === after ? 0 : Number((await git(['rev-list', '--count', `${from}..${after}`], root, 10000)).out) || 1;
      out.pulled = { from: from.slice(0, 7), to: after.slice(0, 7), commits: count, files: changed.length };
      behind = 0; incoming = []; checkedAt = now();
      await readRepo();
      // What to go back to: where this update started, unless it started from the held-back version itself
      if (from !== after && fromBranch !== HELD) keepBefore({ commit: from, branch: repo.branch, at: now() });
    }
    scan.at = 0;
    const need = want.restart === true || (want.restart !== false && (AppVersion.needsRestart(changed) || look().serverStale));
    if (out.reload) {
      reloadAt = now();
      try { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(reloadFile, String(reloadAt)); } catch {}
    }
    if (need) {
      if (supervised) { out.restarting = true; setTimeout(() => exit(AppVersion.RESTART_CODE), opts.exitAfter == null ? 500 : opts.exitAfter); }
      else { out.restartNeeded = true; out.how = 'stop SuperSuit (Ctrl+C in its window) and run "npm run start" again. Started that way, it restarts by itself next time.'; }
    }
    return { ...out, summary: AppVersion.summary(out), ...info() };
  }

  /** d: { requireAuth, json, mayUseLocal(req), bridgeAuth, fromThisComputer(req) } */
  function mount(app, d) {
    const local = (req, res, next) => d.mayUseLocal(req) ? next() : res.status(403).json({ error: 'Updating works only on the computer SuperSuit runs on, or for an administrator.' });
    app.get('/api/version', d.requireAuth, async (req, res) => { await ready; res.json({ ...info(), mayUpdate: !desktop && d.mayUseLocal(req) }); });
    // What changed (#1487): the changelog's entries, newest first, for the page to compare with what it showed last
    app.get('/api/version/changes', d.requireAuth, (req, res) => {
      let text = '';
      try { text = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8'); } catch {}
      res.json({ entries: require('./whats-new').parse(text) });
    });
    app.post('/api/version/check', d.requireAuth, local, async (req, res) => res.json({ ...(await check()), mayUpdate: !desktop }));
    app.post('/api/version/update', d.requireAuth, d.json, local, async (req, res) => res.json(await update(req.body || {})));
    // The same for an AI app on this computer, with its link token (the plugin's supersuit_version and update_supersuit)
    const linkLocal = (req, res, next) => {
      if (req.bridgeLink && req.bridgeLink.readOnly && req.method !== 'GET') return res.status(403).json({ error: 'This link is read only, so it may not update SuperSuit.' });
      if (!d.fromThisComputer(req) && req.method !== 'GET') return res.status(403).json({ error: 'Only an app on the computer SuperSuit runs on may update it.' });
      next();
    };
    app.get('/api/bridge/version', d.bridgeAuth, async (req, res) => { await ready; res.json(req.query.check ? await check() : info()); });
    app.post('/api/bridge/update', d.bridgeAuth, d.json, linkLocal, async (req, res) => res.json(await update(req.body || {})));
  }

  return { info, check, update, mount, ready };
}

module.exports = { create };
