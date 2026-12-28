// The version tag and update in place (#1484): what the tag says, the supervisor, the update's steps with a
// stand-in for git, and a real server restarted under the supervisor with the sign-in kept
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { EventEmitter } = require("events");
const V = require("../modules/app-version");
const Supervisor = require("../modules/supervisor");
const Update = require("../modules/app-update-server");

test("the tag's words: current, reload, restart, behind", () => {
  const loaded = { boot: "a", assetsAt: 100, reloadAt: 5 };
  assert.strictEqual(V.label({ version: "1.2.0", commit: "54c9e71" }), "v1.2.0 · 54c9e71");
  assert.strictEqual(V.label({ version: "1.2.0" }), "v1.2.0");
  assert.strictEqual(V.state({ boot: "a", assetsAt: 100 }, loaded), "current");
  assert.strictEqual(V.state({ boot: "a", assetsAt: 101 }, loaded), "reload");     // a page file changed on disk
  assert.strictEqual(V.state({ boot: "b", assetsAt: 100 }, loaded), "reload");     // the server started again
  assert.strictEqual(V.state({ boot: "a", assetsAt: 100, serverStale: true }, loaded), "restart");
  assert.strictEqual(V.state({ boot: "a", assetsAt: 100, behind: 3 }, loaded), "behind");
  assert.strictEqual(V.shouldReload({ reloadAt: 6 }, loaded), true);
  assert.strictEqual(V.shouldReload({ reloadAt: 5 }, loaded), false);
});

test("which changed files mean the server starts again", () => {
  assert.strictEqual(V.needsRestart(["styles/x.css", "opencase.html", "docs/GUIDE.md", "test/a.test.js"]), false);
  assert.strictEqual(V.needsRestart(["styles/x.css", "modules/payments.js"]), true);
  assert.strictEqual(V.needsRestart(["server.js"]), true);
  assert.strictEqual(V.needsRestart(["package.json"]), true);
  assert.strictEqual(V.needsRestart([]), false);
  assert.match(V.summary({ pulled: { from: "aaa", to: "bbb", commits: 2 }, restarting: true, reload: true }), /2 new commits.*starting again.*reload/);
  assert.match(V.summary({ restartNeeded: true, how: "stop it and start it." }), /has to be started again/);
});

test("the supervisor starts the server again on the restart code, and ends on any other", () => {
  const kids = [], exits = [], logs = [];
  const fake = () => { const k = new EventEmitter(); k.kill = sig => { k.killed = sig; }; kids.push(k); return k; };
  const proc = new EventEmitter();
  let t = 0;
  Supervisor.run({ spawn: fake, script: "server.js", args: [], env: {}, exit: c => exits.push(c), log: l => logs.push(l), proc, now: () => (t += 10000) });
  assert.strictEqual(kids.length, 1);
  kids[0].emit("exit", V.RESTART_CODE, null);
  assert.strictEqual(kids.length, 2);
  assert.deepStrictEqual(exits, []);
  kids[1].emit("exit", 3, null);
  assert.deepStrictEqual(exits, [3]);

  // a stop from outside reaches the server, and the supervisor ends with it
  const kids2 = [], exits2 = [], proc2 = new EventEmitter();
  Supervisor.run({ spawn: () => { const k = new EventEmitter(); k.kill = sig => { k.killed = sig; }; kids2.push(k); return k; }, env: {}, exit: c => exits2.push(c), log() {}, proc: proc2 });
  proc2.emit("SIGTERM");
  assert.strictEqual(kids2[0].killed, "SIGTERM");
  kids2[0].emit("exit", null, "SIGTERM");
  assert.deepStrictEqual(exits2, [0]);

  // restarting over and over within seconds stops instead of spinning
  const kids3 = [], exits3 = [];
  Supervisor.run({ spawn: () => { const k = new EventEmitter(); k.kill = () => {}; kids3.push(k); return k; }, env: {}, exit: c => exits3.push(c), log() {}, proc: new EventEmitter(), now: () => 1000, maxFast: 3 });
  for (let i = 0; i < 3; i++) kids3[i].emit("exit", V.RESTART_CODE, null);
  assert.deepStrictEqual(exits3, [1]);
  assert.strictEqual(kids3.length, 3);
});

// A stand-in for git: a repository two commits behind, whose pull changes the files given
function fakeGit(changed, { fail = "" } = {}) {
  let head = "aaaaaaa1111111111111111111111111111111aa";
  const calls = [];
  const git = async args => {
    calls.push(args.join(" "));
    const a = args.join(" ");
    if (a === "rev-parse --short HEAD") return { ok: true, out: head.slice(0, 7) };
    if (a === "rev-parse --abbrev-ref HEAD") return { ok: true, out: "main" };
    if (a.startsWith("log -1")) return { ok: true, out: "2026-12-27T07:00:00+00:00" };
    if (a === "rev-parse HEAD") return { ok: true, out: head };
    if (a.startsWith("fetch")) return { ok: true, out: "" };
    if (a === "rev-list --count HEAD..@{u}") return { ok: true, out: head.startsWith("a") ? "2" : "0" };
    if (a.startsWith("log --format=%s")) return { ok: true, out: "Inbox folder\nPinned sources" };
    if (a.startsWith("pull")) { if (fail) return { ok: false, err: `hint: x\nfatal: ${fail}` }; head = "bbbbbbb2222222222222222222222222222222bb"; return { ok: true, out: "" }; }
    if (a.startsWith("diff --name-only")) return { ok: true, out: changed.join("\n") };
    if (a.startsWith("rev-list --count")) return { ok: true, out: "2" };
    return { ok: false, err: `unexpected: ${a}` };
  };
  return { git, calls };
}
const make = (changed, extra = {}) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "upd-"));
  const exits = [];
  const { gitOpts, ...rest } = extra;
  const g = fakeGit(changed, gitOpts);
  const u = Update.create({ root: path.join(__dirname, ".."), dataDir, version: "1.2.0", git: g.git, exit: c => exits.push(c), exitAfter: 0, loaded: () => [], supervised: true, desktop: false, ...rest });
  return { u, exits, dataDir, calls: g.calls };
};
const tick = () => new Promise(r => setTimeout(r, 20));

test("check finds the newer commits; update pulls, restarts for server code and asks pages to reload", async () => {
  const { u, exits, dataDir } = make(["modules/payments.js", "styles/x.css"]);
  await u.ready;
  assert.strictEqual(u.info().commit, "aaaaaaa");
  assert.strictEqual(u.info().behind, null);
  const checked = await u.check();
  assert.strictEqual(checked.behind, 2);
  assert.deepStrictEqual(checked.incoming, ["Inbox folder", "Pinned sources"]);
  const out = await u.update({ pull: true });
  assert.deepStrictEqual(out.pulled, { from: "aaaaaaa", to: "bbbbbbb", commits: 2, files: 2 });
  assert.strictEqual(out.restarting, true);
  assert.strictEqual(out.commit, "bbbbbbb");
  assert.strictEqual(out.behind, 0);
  assert.ok(out.reloadAt > 0);
  assert.strictEqual(Number(fs.readFileSync(path.join(dataDir, "page-reload"), "utf8")), out.reloadAt);   // the new process tells pages too
  await tick();
  assert.deepStrictEqual(exits, [V.RESTART_CODE]);
});

test("a pull of page files only reloads without a restart; a refused pull changes nothing", async () => {
  const a = make(["styles/x.css", "opencase.html"]);
  const out = await a.u.update({ pull: true });
  assert.strictEqual(out.restarting, undefined);
  assert.strictEqual(out.reload, true);
  await tick();
  assert.deepStrictEqual(a.exits, []);

  const b = make([], { gitOpts: { fail: "Not possible to fast-forward, aborting." } });
  const refused = await b.u.update({ pull: true });
  assert.match(refused.error, /nothing was changed: fatal: Not possible to fast-forward/);
  await tick();
  assert.deepStrictEqual(b.exits, []);
  assert.ok(!fs.existsSync(path.join(b.dataDir, "page-reload")));
});

test("not under the supervisor it says how to restart; the desktop app is left to its own updater", async () => {
  const a = make([], { supervised: false });
  const out = await a.u.update({ restart: true });
  assert.strictEqual(out.restartNeeded, true);
  assert.match(out.summary, /npm run start/);
  await tick();
  assert.deepStrictEqual(a.exits, []);
  const d = make([], { desktop: true });
  assert.match((await d.u.update({ pull: true })).error, /desktop app updates itself/);
  assert.match((await d.u.check()).error, /File → Check for updates/);
});

test("a server file changed since the server started shows as needing a restart", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "upd-root-"));
  fs.writeFileSync(path.join(dir, "server.js"), "// old");
  let clock = Date.now() + 60_000;   // the server "started" after the file was last written
  const u = Update.create({ root: dir, dataDir: dir, version: "1.0.0", git: async () => ({ ok: false, err: "not a repository" }), loaded: () => [path.join(dir, "server.js")], now: () => clock, supervised: true, exit() {} });
  await u.ready;
  assert.strictEqual(u.info().git, false);
  assert.strictEqual(u.info().serverStale, false);
  const later = new Date(clock + 5000);
  fs.utimesSync(path.join(dir, "server.js"), later, later);
  clock += 10_000;
  assert.strictEqual(u.info().serverStale, true);
  assert.match((await u.check()).error, /isn't a git checkout/);
});

// The real thing: `node start.js`, sign in, ask for a restart, and the same cookie works on the new process
test("a restart under the supervisor keeps the sign-in", { timeout: 90_000 }, async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "upd-run-"));
  const port = 17000 + Math.floor(Math.random() * 800);
  const env = { ...process.env, PORT: String(port), HOST: "127.0.0.1", OPENCASE_NO_AUTO_INSTALL: "1" };
  delete env.JWT_SECRET; delete env.NODE_ENV; delete env.SUPERSUIT_DESKTOP;
  const sup = spawn(process.execPath, [path.join(__dirname, "..", "start.js")], { cwd, env, stdio: "ignore" });
  const base = `http://127.0.0.1:${port}`;
  const until = async (fn, ms = 40_000) => { const end = Date.now() + ms; for (;;) { try { const v = await fn(); if (v) return v; } catch {} if (Date.now() > end) throw new Error("timed out"); await new Promise(r => setTimeout(r, 300)); } };
  try {
    await until(async () => (await fetch(`${base}/api/auth/first-run`)).ok);
    const reg = await fetch(`${base}/api/auth/register`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "pat@example.com", password: "a-long-password-1" }) });
    const cookie = (reg.headers.getSetCookie() || []).map(c => c.split(";")[0]).join("; ");
    assert.ok(/token=/.test(cookie), "the first account is signed in");
    const first = await (await fetch(`${base}/api/version`, { headers: { cookie } })).json();
    assert.strictEqual(first.supervised, true);
    assert.strictEqual(first.mayUpdate, true);
    assert.ok(first.version && first.boot);
    assert.ok(fs.existsSync(path.join(cwd, "data", "jwt-secret")));

    const out = await (await fetch(`${base}/api/version/update`, { method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify({ restart: true }) })).json();
    assert.strictEqual(out.restarting, true);
    const second = await until(async () => { const r = await fetch(`${base}/api/version`, { headers: { cookie } }); const j = r.ok && await r.json(); return j && j.boot !== first.boot && j; });
    assert.notStrictEqual(second.boot, first.boot);           // a new process…
    assert.strictEqual(second.reloadAt, out.reloadAt);        // …that still tells open pages to reload
    assert.strictEqual(second.supervised, true);
    // someone else's request, and one with no sign-in, are refused
    assert.strictEqual((await fetch(`${base}/api/version`)).status, 401);
  } finally {
    // Windows has no signal to pass on: end the supervisor and the server under it together
    if (process.platform === "win32") require("child_process").spawnSync("taskkill", ["/pid", String(sup.pid), "/T", "/F"]);
    else sup.kill("SIGTERM");
    await new Promise(r => { sup.once("exit", r); setTimeout(r, 5000); });
  }
});

// Go back (#1489), with real git: an update, back to the version before it, and forward again
test("with a real repository: update, go back a version, return to the newest; a local change is named", { timeout: 60_000 }, async () => {
  const { execFileSync } = require("child_process");
  const top = fs.mkdtempSync(path.join(os.tmpdir(), "upd-git-"));
  const origin = path.join(top, "origin"), clone = path.join(top, "clone"), dataDir = path.join(top, "data");
  const g = (cwd, ...a) => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", ...a], { cwd, stdio: ["ignore", "pipe", "pipe"] }).toString().trim();
  fs.mkdirSync(origin);
  g(origin, "init", "-q", "-b", "main");
  fs.writeFileSync(path.join(origin, "server.js"), "// one\n"); fs.writeFileSync(path.join(origin, "notes.md"), "one\n");
  g(origin, "add", "."); g(origin, "commit", "-q", "-m", "one");
  g(top, "clone", "-q", origin, clone);
  const first = g(clone, "rev-parse", "HEAD");
  fs.writeFileSync(path.join(origin, "server.js"), "// two\n");
  g(origin, "commit", "-q", "-am", "Second version");
  const second = g(origin, "rev-parse", "HEAD");

  const exits = [];
  const u = Update.create({ root: clone, dataDir, version: "1.0.0", supervised: true, desktop: false, exit: c => exits.push(c), exitAfter: 0, loaded: () => [] });
  await u.ready;
  assert.strictEqual(u.info().canGoBack, false);
  assert.match((await u.update({ back: true })).error, /No update has been made from here/);
  assert.strictEqual((await u.check()).behind, 1);

  // a change of the person's own in a file the update also changes: refused, and the file is named
  fs.writeFileSync(path.join(clone, "server.js"), "// mine\n");
  const refused = await u.update({ pull: true });
  assert.match(refused.error, /nothing was changed: changes made on this computer are in the way \(server\.js\)\./);
  assert.strictEqual(g(clone, "rev-parse", "HEAD"), first);
  g(clone, "checkout", "-q", "server.js");

  const up = await u.update({ pull: true });
  assert.strictEqual(up.pulled.commits, 1);
  assert.strictEqual(up.restarting, true);                   // server.js changed
  assert.strictEqual(g(clone, "rev-parse", "HEAD"), second);
  assert.deepStrictEqual([up.canGoBack, up.heldBack, up.before.commit], [true, false, first.slice(0, 7)]);

  const back = await u.update({ back: true });
  assert.deepStrictEqual(back.back, { from: second.slice(0, 7), to: first.slice(0, 7) });
  assert.match(back.summary, /Went back to the version before the update/);
  assert.strictEqual(g(clone, "rev-parse", "HEAD"), first);
  assert.strictEqual(fs.readFileSync(path.join(clone, "server.js"), "utf8").trim(), "// one");   // git on Windows checks out CRLF
  assert.deepStrictEqual([back.heldBack, back.canGoBack, back.branch], [true, false, "supersuit-before-update"]);
  assert.strictEqual(g(clone, "rev-parse", "main"), second);   // nothing thrown away: main still has the update
  assert.match((await u.update({ back: true })).error, /already the version from before/);
  assert.strictEqual((await u.check()).behind, 1);             // compared with the branch it left

  // a new process remembers (the file in data/), and Update now returns to the newest
  const u2 = Update.create({ root: clone, dataDir, version: "1.0.0", supervised: true, desktop: false, exit() {}, exitAfter: 0, loaded: () => [] });
  await u2.ready;
  assert.strictEqual(u2.info().heldBack, true);
  const fwd = await u2.update({ pull: true });
  assert.strictEqual(g(clone, "rev-parse", "HEAD"), second);
  assert.deepStrictEqual([fwd.branch, fwd.heldBack, fwd.canGoBack], ["main", false, true]);
  await tick();
});
