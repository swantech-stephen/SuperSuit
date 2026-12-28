// The problems log (#1486): what is kept (no case text), repeats, the server's own notes, and the plugin's tool
const test = require("node:test");
const assert = require("node:assert");
const { EventEmitter } = require("events");
const P = require("../modules/problems");
const Server = require("../modules/problems-server");
const McpHttp = require("../modules/mcp-http");

test("an entry keeps what the code said, not what a document or a person said", () => {
  const e = P.clean({ kind: "error", message: `Cannot read properties of undefined (reading 'pages') while reading "Dear Mr. Okafor, your deposit of $1,850 will not be returned because"`, source: "http://localhost:13641/modules/render-exhibits.js?v=3&case=Stone%20v%20Harbor", line: 212, window: "Security deposit", at: 5 }, 1000);
  assert.strictEqual(e.message, `Cannot read properties of undefined (reading 'pages') while reading "…"`);
  assert.strictEqual(e.source, "/modules/render-exhibits.js:212");
  assert.strictEqual(e.where, "page");
  assert.strictEqual(e.window, "Security deposit");
  assert.strictEqual(P.clean({ message: "x", kind: "nonsense", at: 9e15 }, 1000).at, 1000);   // a time from the future isn't kept
  assert.strictEqual(P.clean({ message: "x", kind: "nonsense" }).kind, "error");
  assert.strictEqual(P.clean({ message: "   " }), null);
  assert.strictEqual(P.scrub("Failed to fetch https://api.example.com/v1/chat?key=sk-abc123 today"), "Failed to fetch /v1/chat today");
  assert.strictEqual(P.clean({ message: "m".repeat(900) }).message.length, 300);
});

test("the log keeps the newest, counts a repeat once, and lists newest first", () => {
  const log = P.createLog({ max: 3 });
  log.add({ message: "a", at: 1 }, 100); log.add({ message: "b", at: 2 }, 100); log.add({ message: "a", at: 3 }, 100);
  assert.deepStrictEqual(log.list().map(e => [e.message, e.times || 1]), [["a", 2], ["b", 1]]);
  log.add({ message: "c", at: 4 }, 100); log.add({ message: "d", at: 5 }, 100);
  assert.deepStrictEqual(log.list().map(e => e.message), ["d", "c", "a"]);
  assert.deepStrictEqual(P.since(log.list(), 4).map(e => e.message), ["d"]);
  assert.strictEqual(P.summary([]), "No problems recorded.");
  assert.match(P.summary(log.list(), { now: 5 + 3 * 60000 }), /^3 problems recorded \(3 on the page, 0 on the server\), newest first:\n\[page\] d, 3 min ago/);
});

test("the server notes a 5xx answer and an uncaught error, each person sees their own page's and the server's", () => {
  let t = 1000;
  const s = Server.create({ commit: () => "abc1234", now: () => (t += 10) });
  // a request that ends in a 500
  let use; s.watch({ use: fn => { use = fn; } });
  const res = new EventEmitter(); res.statusCode = 500;
  use({ method: "POST", path: "/api/case/save", originalUrl: "/api/case/save?key=Stone%20v%20Harbor" }, res, () => {});
  res.emit("finish");
  const ok = new EventEmitter(); ok.statusCode = 200;
  use({ method: "GET", path: "/api/case", originalUrl: "/api/case" }, ok, () => {}); ok.emit("finish");
  // an error nothing caught
  const proc = new EventEmitter(); s.watchProcess(proc);
  const err = new Error("db is closed"); err.stack = "Error: db is closed\n    at save (/srv/SuperSuit/modules/case-images-server.js:88:13)";
  proc.emit("uncaughtExceptionMonitor", err);
  assert.strictEqual(s.report(7, [{ kind: "error", message: "renderExhibits is not defined", source: "http://x/modules/a.js", line: 3 }, { message: "" }]), 1);
  s.report(8, { kind: "promise", message: "other person's page" });

  const mine = s.list(7);
  assert.deepStrictEqual(mine.map(e => [e.where, e.kind, e.message]), [
    ["page", "error", "renderExhibits is not defined"],
    ["server", "crash", "db is closed"],
    ["server", "request", "POST /api/case/save answered 500"]]);
  assert.strictEqual(mine[1].source, "modules/case-images-server.js:88");
  assert.strictEqual(mine[2].commit, "abc1234");
  assert.ok(!JSON.stringify(mine).includes("Stone"));
  s.clear(7);
  assert.deepStrictEqual(s.list(7), []);
  assert.strictEqual(s.list(8).length, 1);
});

test("supersuit_problems reads them through /mcp, with no tab open", async () => {
  const bridge = { status: () => ({ connected: false }), tools: () => [], call: async () => ({}) };
  const problems = { list: user => [{ where: "page", kind: "error", message: "renderExhibits is not defined", source: "/modules/a.js:3", window: "Documents", at: Date.now() - 120000, commit: "abc1234", times: 2 }, { where: "server", kind: "request", message: "POST /api/case/save answered 500", at: Date.now() - 7200000 }] };
  const mcp = McpHttp.create({ bridge, problems });
  const post = body => mcp.post({ body, headers: {}, socket: { remoteAddress: "192.168.1.20" } }, 1);
  const names = (await post({ jsonrpc: "2.0", id: 1, method: "tools/list" })).body.result.tools.map(t => t.name);
  assert.deepStrictEqual(names, ["supersuit_status", "supersuit_problems"]);
  const text = (await post({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "supersuit_problems", arguments: {} } })).body.result.content[0].text;
  assert.match(text, /^2 problems recorded \(1 on the page, 1 on the server\), newest first:\n\[page\] renderExhibits is not defined \(\/modules\/a\.js:3\) in "Documents" ×2, 2 min ago, on abc1234\n\[server\] POST \/api\/case\/save answered 500, 2 h ago$/);
  const none = McpHttp.create({ bridge, problems: { list: () => [] } });
  assert.strictEqual((await none.post({ body: { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "supersuit_problems", arguments: {} } }, headers: {}, socket: { remoteAddress: "127.0.0.1" } }, 1)).body.result.content[0].text, "No problems recorded.");
});

test("the plugin's route answers for the link's person (it has no sign-in, only the link's token)", () => {
  const { create } = require("../modules/problems-server");
  const s = create({ commit: () => "abc1234" });
  s.report(7, [{ kind: "error", message: "x is not defined", source: "http://x/modules/a.js", line: 3 }]);
  const routes = {};
  const app = { get: (p, ...h) => { routes[`GET ${p}`] = h; }, post: (p, ...h) => { routes[`POST ${p}`] = h; }, delete: (p, ...h) => { routes[`DELETE ${p}`] = h; } };
  const pass = (req, res, next) => next();
  s.mount(app, { requireAuth: pass, json: pass, bridgeAuth: (req, res, next) => { req.bridgeUser = 7; next(); } });
  let sent;
  const req = {}, res = { json: body => { sent = body; } };
  const [auth, handler] = routes["GET /api/bridge/problems"];
  auth(req, res, () => handler(req, res));
  assert.strictEqual(sent.problems.length, 1);
  assert.strictEqual(sent.problems[0].message, "x is not defined");
});
