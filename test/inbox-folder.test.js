// The inbox folder (#1481): which files in a folder listing are offered, which wait and which are left, and the
// server's routes over a real temporary folder
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const I = require("../modules/inbox-folder");
const Server = require("../modules/inbox-folder-server");

const NOW = 1_800_000_000_000;
const old = NOW - 60_000;

test("files the upload reads are offered oldest first; the rest wait or are left with a reason", () => {
  const out = I.pick([
    { name: "scan 2.pdf", size: 900, modified: old + 2000 },
    { name: "scan 1.pdf", size: 800, modified: old },
    { name: "photo.JPG", size: 500, modified: old + 1000 },
    { name: "Added", size: 0, modified: old, dir: true },
    { name: ".DS_Store", size: 10, modified: old },
    { name: "~$letter.docx", size: 10, modified: old },
    { name: "statement.pdf.crdownload", size: 10, modified: old },
    { name: "setup.exe", size: 10, modified: old },
    { name: "scanning.pdf", size: 400, modified: NOW - 1000 },
    { name: "empty.pdf", size: 0, modified: old },
    { name: "huge.mp4", size: I.MAX_BYTES + 1, modified: old }
  ], NOW);
  assert.deepStrictEqual(out.files.map(f => f.name), ["scan 1.pdf", "photo.JPG", "scan 2.pdf"]);
  assert.strictEqual(out.files[1].type, "image/jpeg");
  assert.deepStrictEqual(out.waiting.map(w => w.name).sort(), ["empty.pdf", "scanning.pdf"]);
  assert.deepStrictEqual(out.skipped.map(s => s.name).sort(), ["huge.mp4", "setup.exe"]);
  assert.match(out.skipped.find(s => s.name === "setup.exe").why, /doesn't read \.exe/);
});

test("only so many are offered at a time; the rest wait", () => {
  const many = Array.from({ length: I.MAX_FILES + 3 }, (_, i) => ({ name: `p${i}.pdf`, size: 5, modified: old + i }));
  const out = I.pick(many, NOW);
  assert.strictEqual(out.files.length, I.MAX_FILES);
  assert.strictEqual(out.waiting.length, 3);
});

test("the count line and a free name in Added", () => {
  assert.strictEqual(I.summary(1), "1 new file in your inbox folder");
  assert.strictEqual(I.summary(3), "3 new files in your inbox folder");
  assert.strictEqual(I.freeName("scan.pdf", []), "scan.pdf");
  assert.strictEqual(I.freeName("scan.pdf", ["Scan.pdf", "scan (2).pdf"]), "scan (3).pdf");
  assert.strictEqual(I.freeName("notes", ["notes"]), "notes (2)");
});

// The routes, with a tiny stand-in for express and the database
function fakeApp() {
  const routes = {};
  const add = method => (url, ...handlers) => { routes[`${method} ${url}`] = handlers; };
  const rows = new Map();
  const call = async (method, url, { body, query, local = true } = {}) => {
    const req = { user: { id: 7, role: "user" }, body, query: query || {}, local };
    let out = { status: 200 };
    const res = { status(c) { out.status = c; return res; }, json(j) { out.json = j; return res; }, type() { return res; }, end() { return res; },
      on() { return res; }, once() { return res; }, emit() { return true; }, write(c) { out.bytes = Buffer.concat([out.bytes || Buffer.alloc(0), Buffer.from(c)]); return true; } };
    for (const h of routes[`${method} ${url}`]) {
      let nexted = false;
      await h(req, res, () => { nexted = true; });
      if (!nexted) break;
    }
    return out;
  };
  const d = {
    db: { run() {} },
    dbGet: async (sql, [id]) => rows.get(id),
    dbRun: async (sql, params) => {
      if (/^UPDATE/.test(sql)) rows.get(params[0]).enabled = 0;
      else rows.set(params[0], { user_id: params[0], path: params[1], auto: params[2], enabled: 1 });
    },
    requireAuth: (req, res, next) => next(), json: (req, res, next) => next(), mayUseLocal: req => req.local
  };
  return { app: { get: add("GET"), post: add("POST") }, d, call };
}

test("the server: on, list, added moves the file, off; nothing for a request from elsewhere", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "inbox-"));
  const inbox = path.join(dir, "In box");
  const { app, d, call } = fakeApp();
  Server.mount(app, d);

  assert.deepStrictEqual((await call("GET", "/api/inbox-folder", { local: false })).json, { allowed: false, on: false });
  const off = (await call("GET", "/api/inbox-folder")).json;
  assert.strictEqual(off.on, false);
  assert.ok(off.suggested.endsWith(I.DEFAULT_NAME));

  // refused: the home folder itself, and a hidden folder
  assert.strictEqual((await call("POST", "/api/inbox-folder", { body: { on: true, path: os.homedir() } })).status, 400);
  assert.strictEqual((await call("POST", "/api/inbox-folder", { body: { on: true, path: path.join(dir, ".secret") } })).status, 400);

  const on = (await call("POST", "/api/inbox-folder", { body: { on: true, path: inbox, auto: false } })).json;
  assert.strictEqual(on.on, true);
  assert.ok(fs.statSync(inbox).isDirectory());
  assert.deepStrictEqual(on.files, []);

  fs.writeFileSync(path.join(inbox, "receipt.txt"), "Fare paid: $412.00");
  fs.writeFileSync(path.join(inbox, "tool.exe"), "x");
  const past = new Date(Date.now() - 60_000);
  fs.utimesSync(path.join(inbox, "receipt.txt"), past, past);
  const listed = (await call("GET", "/api/inbox-folder")).json;
  assert.deepStrictEqual(listed.files.map(f => f.name), ["receipt.txt"]);
  assert.deepStrictEqual(listed.skipped.map(s => s.name), ["tool.exe"]);

  // a name that isn't offered is never sent or moved, whatever it points at
  assert.strictEqual((await call("GET", "/api/inbox-folder/file", { query: { name: "../../etc/passwd" } })).status, 404);
  assert.strictEqual((await call("GET", "/api/inbox-folder/file", { query: { name: "tool.exe" } })).status, 404);

  fs.mkdirSync(path.join(inbox, I.ADDED));
  fs.writeFileSync(path.join(inbox, I.ADDED, "receipt.txt"), "an earlier one");
  const moved = (await call("POST", "/api/inbox-folder/added", { body: { names: ["receipt.txt", "tool.exe", "../x"] } })).json;
  assert.deepStrictEqual(moved.moved, ["receipt.txt"]);
  assert.deepStrictEqual(moved.left.sort(), ["tool.exe", "x"]);
  assert.strictEqual(fs.readFileSync(path.join(inbox, I.ADDED, "receipt (2).txt"), "utf8"), "Fare paid: $412.00");
  assert.strictEqual(fs.readFileSync(path.join(inbox, I.ADDED, "receipt.txt"), "utf8"), "an earlier one");
  assert.deepStrictEqual(moved.files, []);

  const turnedOff = (await call("POST", "/api/inbox-folder", { body: { on: false } })).json;
  assert.strictEqual(turnedOff.on, false);
  assert.ok(fs.existsSync(path.join(inbox, "tool.exe")));   // turning it off leaves the folder as it is
  fs.rmSync(dir, { recursive: true, force: true });
});
