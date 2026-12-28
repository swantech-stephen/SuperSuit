// Backups on a schedule (#1488): when one is due, which old ones go, and the folder's writer
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const express = require("express");
const B = require("../modules/backup-schedule");
const Server = require("../modules/backup-folder-server");

const DAY = B.DAY;
const f = (matter, day, modified, size = 100) => ({ name: `${matter}-backup-2026-12-${String(day).padStart(2, "0")}.opencase.zip`, size, modified });

test("a backup's name says which matter it is of; other names are refused", () => {
  assert.strictEqual(B.matterOf("Stone_v_Harbor-backup-2026-12-27.opencase.zip"), "Stone_v_Harbor");
  assert.strictEqual(B.matterOf("24-CV-1182-backup-2026-01-02.opencase.zip"), "24-CV-1182");
  assert.strictEqual(B.matterOf("notes.zip"), "");
  assert.strictEqual(B.allowed("Stone-backup-2026-12-27.opencase.zip"), true);
  assert.strictEqual(B.allowed("../Stone-backup-2026-12-27.opencase.zip"), false);
  assert.strictEqual(B.allowed(".Stone-backup-2026-12-27.opencase.zip"), false);
  assert.strictEqual(B.allowed("Stone-backup-2026-12-27.opencase.zip.exe"), false);
});

test("due after the interval, per matter; overdue at more than twice it", () => {
  const now = 100 * DAY;
  const files = [f("Stone", 26, now - 0.5 * DAY), f("Farm", 20, now - 9 * DAY)];
  const daily = { on: true, every: "daily" }, weekly = { on: true, every: "weekly" };
  assert.strictEqual(B.due(daily, files, "Stone", now), false);
  assert.strictEqual(B.due(daily, files, "Farm", now), true);
  assert.strictEqual(B.due(daily, files, "New", now), true);          // never backed up
  assert.strictEqual(B.due(weekly, files, "Farm", now), true);
  assert.strictEqual(B.due({ on: false, every: "daily" }, files, "Farm", now), false);
  assert.strictEqual(B.due(daily, files, "", now), false);
  assert.strictEqual(B.overdue(daily, files, "Farm", now), true);
  assert.strictEqual(B.overdue(weekly, files, "Farm", now), false);
  assert.strictEqual(B.overdue(daily, files, "New", now), false);
  assert.match(B.status(daily, files, "Farm", now), /^Last backup of this matter: 9 days ago \(1 kept\)\. That is longer than it should be/);
  assert.strictEqual(B.status(daily, files, "Stone", now), "Last backup of this matter: 12 hours ago (1 kept).");
  assert.strictEqual(B.status(daily, files, "New", now), "No backup of this matter in the folder yet.");
});

test("only this matter's oldest go, beyond the number kept", () => {
  const files = [f("Stone", 27, 7), f("Stone", 26, 6), f("Stone", 25, 5), f("Stone", 24, 4), f("Farm", 1, 1)];
  assert.deepStrictEqual(B.prune(files, "Stone", { keep: 2 }), ["Stone-backup-2026-12-25.opencase.zip", "Stone-backup-2026-12-24.opencase.zip"]);
  assert.deepStrictEqual(B.prune(files, "Farm", { keep: 1 }), []);
  assert.strictEqual(B.keep({ keep: 0 }), 7);
  assert.strictEqual(B.keep({ keep: 500 }), 60);
});

// The routes, with a small stand-in for the database
async function serve(mayUseLocal = () => true) {
  const rows = new Map();
  const d = {
    db: { run() {} },
    dbGet: async (sql, [id]) => rows.get(id),
    dbRun: async (sql, p) => {
      if (/^UPDATE/.test(sql)) rows.set(p[0], { ...rows.get(p[0]), enabled: 0 });
      else rows.set(p[0], { user_id: p[0], path: p[1], every: p[2], keep: p[3], enabled: 1 });
    },
    requireAuth: (req, res, next) => { req.user = { id: 1 }; next(); },
    json: express.json(),
    mayUseLocal
  };
  const app = express();
  Server.mount(app, d);
  const server = http.createServer(app);
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, close: () => new Promise(r => server.close(r)) };
}
const post = (url, body) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(r => r.json());
const send = (base, name, bytes) => fetch(`${base}/api/backup-folder/file?name=${encodeURIComponent(name)}`, { method: "POST", headers: { "Content-Type": "application/zip" }, body: bytes });

test("the folder: turned on, a backup written whole, the oldest removed, a bad name refused", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bk-"));
  const folder = path.join(dir, "Backups");
  const s = await serve();
  try {
    assert.strictEqual((await (await fetch(`${s.base}/api/backup-folder`)).json()).on, false);
    assert.match((await post(`${s.base}/api/backup-folder`, { on: true, path: os.homedir() })).error, /folder of its own/);
    const on = await post(`${s.base}/api/backup-folder`, { on: true, path: folder, every: "weekly", keep: 2 });
    assert.deepStrictEqual([on.on, on.path, on.every, on.keep, on.files], [true, folder, "weekly", 2, []]);
    assert.ok(fs.existsSync(folder));

    const zip = Buffer.alloc(5000, 7);
    for (const day of [24, 25, 26]) {
      const name = `Stone-backup-2026-12-${day}.opencase.zip`;
      const out = await (await send(s.base, name, zip)).json();
      assert.strictEqual(out.saved, name);
      assert.strictEqual(out.size, 5000);
      const t = new Date(2026, 11, day); fs.utimesSync(path.join(folder, name), t, t);
    }
    fs.writeFileSync(path.join(folder, "Farm-backup-2026-01-01.opencase.zip"), zip);
    fs.writeFileSync(path.join(folder, "my notes.txt"), "kept");
    const last = await (await send(s.base, "Stone-backup-2026-12-27.opencase.zip", zip)).json();
    assert.deepStrictEqual(last.removed, ["Stone-backup-2026-12-25.opencase.zip"]);   // the 24th went when the 26th was written
    assert.deepStrictEqual(fs.readdirSync(folder).sort(), ["Farm-backup-2026-01-01.opencase.zip", "Stone-backup-2026-12-26.opencase.zip", "Stone-backup-2026-12-27.opencase.zip", "my notes.txt"]);
    assert.deepStrictEqual(last.files.map(x => x.name).includes("my notes.txt"), false);

    assert.strictEqual((await send(s.base, "../../evil-backup-2026-12-27.opencase.zip", zip)).status, 200);   // only the last part of a path is used
    assert.ok(fs.existsSync(path.join(folder, "evil-backup-2026-12-27.opencase.zip")));
    assert.ok(!fs.existsSync(path.join(dir, "evil-backup-2026-12-27.opencase.zip")));
    assert.strictEqual((await send(s.base, "run.exe", zip)).status, 400);
    assert.strictEqual((await send(s.base, "Empty-backup-2026-12-27.opencase.zip", Buffer.alloc(0))).status, 500);
    assert.ok(!fs.readdirSync(folder).some(n => n.includes("Empty") || n.endsWith(".part")));

    assert.strictEqual((await post(`${s.base}/api/backup-folder`, { on: false })).on, false);
    assert.strictEqual((await send(s.base, "Stone-backup-2026-12-28.opencase.zip", zip)).status, 400);
    assert.ok(fs.existsSync(path.join(folder, "Stone-backup-2026-12-27.opencase.zip")));   // turning it off removes nothing
  } finally { await s.close(); }
});

test("from another computer, and not an administrator: not offered", async () => {
  const s = await serve(() => false);
  try {
    assert.deepStrictEqual(await (await fetch(`${s.base}/api/backup-folder`)).json(), { allowed: false, on: false });
    assert.deepStrictEqual(await (await send(s.base, "Stone-backup-2026-12-27.opencase.zip", Buffer.alloc(100))).json(), { allowed: false, on: false });
  } finally { await s.close(); }
});
