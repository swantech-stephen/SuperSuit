// The problems log's server side (#1486). Server-only. Keeps, in memory, what each person's pages reported and
// what the server itself got wrong (a request it answered with a 5xx, an error nothing caught), and hands both to
// the page and to a linked AI app. Cleaning and wording: problems.js. Nothing is written to disk.
const Problems = require('./problems');

function create(opts = {}) {
  let commit = opts.commit || (() => '');
  const now = opts.now || (() => Date.now());
  const server = Problems.createLog();
  const pages = new Map();   // user id → log
  const pageLog = id => { if (!pages.has(id)) pages.set(id, Problems.createLog()); return pages.get(id); };

  const record = entry => server.add({ ...entry, where: 'server', commit: commit() }, now());
  const report = (userId, entries) => (Array.isArray(entries) ? entries : [entries]).slice(0, 20).map(e => pageLog(userId).add({ ...e, where: 'page' }, now())).filter(Boolean).length;
  const list = userId => [...pageLog(userId).list(), ...server.list()].sort((a, b) => b.at - a.at);
  const clear = userId => { pageLog(userId).clear(); server.clear(); };

  /** Before the routes: notes every request the server answered with a 5xx */
  function watch(app) {
    app.use((req, res, next) => {
      res.on('finish', () => { if (res.statusCode >= 500 && !/^\/api\/problems/.test(req.path)) record({ kind: 'request', message: `${req.method} ${Problems.pathOf(req.originalUrl)} answered ${res.statusCode}` }); });
      next();
    });
  }
  /** An error nothing caught: noted on its way past, without changing what Node does with it */
  function watchProcess(proc = process) {
    proc.on('uncaughtExceptionMonitor', err => record({ kind: 'crash', message: (err && err.message) || String(err), source: firstFrame(err) }));
  }
  const firstFrame = err => { const m = String((err && err.stack) || '').match(/\(?([^()\s]+\.js):(\d+):\d+\)?/); return m ? `${m[1].replace(/\\/g, '/').split('/').slice(-2).join('/')}:${m[2]}` : ''; };

  /** d: { requireAuth, json, bridgeAuth } */
  function mount(app, d) {
    app.get('/api/problems', d.requireAuth, (req, res) => res.json({ problems: list(req.user.id) }));
    app.post('/api/problems', d.requireAuth, d.json, (req, res) => res.json({ kept: report(req.user.id, (req.body || {}).problems || []) }));
    app.delete('/api/problems', d.requireAuth, (req, res) => { clear(req.user.id); res.json({ problems: [] }); });
    // A linked AI app reads them (supersuit_problems); it can't clear them
    app.get('/api/bridge/problems', d.bridgeAuth, (req, res) => res.json({ problems: list(req.bridgeUser) }));   // the link's person, not a signed-in one
  }

  return { record, report, list, clear, watch, watchProcess, mount, setCommit: fn => { commit = fn; } };
}

module.exports = { create };
