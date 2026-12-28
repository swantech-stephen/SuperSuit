// SuperSuit as an MCP server at an address (#1442): the plugin's script, run by the server for apps that connect by
// address. Same tools and rules as the stdio script; a session remembers which app it is.
const test = require("node:test");
const assert = require("node:assert");
const McpHttp = require("../modules/mcp-http");
const McpSetup = require("../modules/mcp-setup");
const ClaudeBridge = require("../modules/claude-bridge");

const tool = (name, edits = false, core = false) => ({ name, description: `${name} tool`, inputSchema: { type: "object", properties: {} }, edits, core });
function fakeBridge(tools, { connected = true } = {}) {
  const calls = [];
  return {
    calls,
    status: () => ({ connected, caseTitle: "Stone v. Harbor", allowEdits: tools.some(t => t.edits), tools: tools.length }),
    tools: () => (connected ? tools : []),
    call: async (user, name, args) => { calls.push({ user, name, args }); return name === "list_documents" ? { documents: [{ ref: "Exhibit 1", pages: 2, title: "Lease" }] } : name === "read_pages" ? { text: "=== Exhibit 1, Pg 2 ===\n30 days notice" } : { ok: name }; }
  };
}
const req = (body, headers = {}) => ({ body, headers });
const rpc = (id, method, params) => ({ jsonrpc: "2.0", id, method, params });

test("initialize opens a session; tools, a call and a document come back as JSON", async () => {
  const bridge = fakeBridge([tool("get_case_overview", false, true), tool("list_documents"), tool("read_pages")]);
  const mcp = McpHttp.create({ bridge });
  const init = await mcp.post(req(rpc(1, "initialize", { protocolVersion: "2025-06-18", clientInfo: { name: "cursor" } })), 7);
  assert.equal(init.status, 200);
  assert.equal(init.body.result.serverInfo.name, "supersuit");
  const sid = init.headers["Mcp-Session-Id"];
  assert.match(sid, /^[0-9a-f]{32}$/);
  assert.equal((await mcp.post(req({ jsonrpc: "2.0", method: "notifications/initialized" }, { "mcp-session-id": sid }), 7)).status, 202);
  const list = await mcp.post(req(rpc(2, "tools/list"), { "mcp-session-id": sid }), 7);
  assert.deepEqual(list.body.result.tools.map(t => t.name), ["supersuit_status", "get_case_overview", "list_documents", "read_pages"]);
  const call = await mcp.post(req(rpc(3, "tools/call", { name: "get_case_overview", arguments: {} }), { "mcp-session-id": sid }), 7);
  assert.match(call.body.result.content[0].text, /get_case_overview/);
  assert.deepEqual(bridge.calls[0], { user: 7, name: "get_case_overview", args: {} });
  const page = await mcp.post(req(rpc(4, "resources/read", { uri: "supersuit://document/Exhibit%201/page/2" }), { "mcp-session-id": sid }), 7);
  assert.match(page.body.result.contents[0].text, /30 days notice/);
});

test("a list of messages gets a list back, and bad input is refused", async () => {
  const mcp = McpHttp.create({ bridge: fakeBridge([tool("list_documents")]) });
  const out = await mcp.post(req([rpc(1, "ping"), { jsonrpc: "2.0", method: "notifications/initialized" }, rpc(2, "nope")]), 1);
  assert.equal(out.body.length, 2);
  assert.deepEqual(out.body[0].result, {});
  assert.equal(out.body[1].error.code, -32601);
  assert.equal((await mcp.post(req({ hello: 1 }), 1)).status, 400);
  assert.equal((await mcp.post(req([]), 1)).status, 400);
});

test("many tools: Claude Code gets them all, another app the short list, remembered by its session", async () => {
  const tools = [tool("get_case_overview", false, true), ...Array.from({ length: 120 }, (_, i) => tool(`tool_${i}`))];
  const mcp = McpHttp.create({ bridge: fakeBridge(tools) });
  const names = async client => {
    const sid = (await mcp.post(req(rpc(1, "initialize", { clientInfo: { name: client } })), 3)).headers["Mcp-Session-Id"];
    return (await mcp.post(req(rpc(2, "tools/list"), { "mcp-session-id": sid }), 3)).body.result.tools.map(t => t.name);
  };
  assert.equal((await names("claude-code")).length, 122);
  assert.deepEqual(await names("LM Studio"), ["supersuit_status", "get_case_overview", "find_tools", "call_tool"]);
  // no session (or someone else's): treated as an unknown app, never as another person
  const other = (await mcp.post(req(rpc(1, "initialize", { clientInfo: { name: "claude-code" } })), 3)).headers["Mcp-Session-Id"];
  assert.equal((await mcp.post(req(rpc(2, "tools/list"), { "mcp-session-id": other }), 4)).body.result.tools.length, 4);
  // the short list reaches the rest
  const sid = (await mcp.post(req(rpc(1, "initialize", { clientInfo: { name: "cursor" } })), 3)).headers["Mcp-Session-Id"];
  const found = await mcp.post(req(rpc(3, "tools/call", { name: "find_tools", arguments: { query: "tool 17" } }), { "mcp-session-id": sid }), 3);
  assert.match(found.body.result.content[0].text, /tool_17/);
  const ran = await mcp.post(req(rpc(4, "tools/call", { name: "call_tool", arguments: { name: "tool_17", arguments: {} } }), { "mcp-session-id": sid }), 3);
  assert.match(ran.body.result.content[0].text, /tool_17/);
});

test("ending a session, and a web page on another site is turned away", async () => {
  const mcp = McpHttp.create({ bridge: fakeBridge([tool("list_documents")]) });
  const sid = (await mcp.post(req(rpc(1, "initialize", { clientInfo: { name: "x" } })), 2)).headers["Mcp-Session-Id"];
  assert.equal(mcp.close(req(null, { "mcp-session-id": sid }), 9).status, 404, "not someone else's");
  assert.equal(mcp.close(req(null, { "mcp-session-id": sid }), 2).status, 204);
  assert.equal(mcp.close(req(null, { "mcp-session-id": sid }), 2).status, 404);
  assert.equal((await mcp.post(req(rpc(1, "ping"), { origin: "https://evil.example", host: "localhost:13641" }), 2)).status, 403);
  assert.equal((await mcp.post(req(rpc(1, "ping"), { origin: "http://localhost:5173", host: "localhost:13641" }), 2)).status, 200);
  assert.equal((await mcp.post(req(rpc(1, "ping"), { origin: "http://192.168.1.5:13641", host: "192.168.1.5:13641" }), 2)).status, 200);
});

test("with the real bridge and no tab: only the status tool, which says how to connect", async () => {
  const mcp = McpHttp.create({ bridge: ClaudeBridge.create() });
  const list = await mcp.post(req(rpc(1, "tools/list")), 5);
  assert.deepEqual(list.body.result.tools.map(t => t.name), ["supersuit_status"]);
  const status = await mcp.post(req(rpc(2, "tools/call", { name: "supersuit_status", arguments: {} })), 5);
  assert.match(status.body.result.content[0].text, /no tab is connected/);
});

test("setup text for each app carries the address and the token", () => {
  const apps = McpSetup.apps({ url: "http://localhost:13641/", token: "tok123", script: "/opt/supersuit/claude-code-plugin/supersuit-mcp.js" });
  assert.deepEqual(apps.map(a => a.id), ["claude-code", "claude-desktop", "cursor", "vscode", "lm-studio", "gemini", "codex", "other"]);
  const by = id => apps.find(a => a.id === id);
  assert.deepEqual(JSON.parse(by("cursor").text), { mcpServers: { supersuit: { url: "http://localhost:13641/mcp", headers: { Authorization: "Bearer tok123" } } } });
  assert.equal(JSON.parse(by("vscode").text).servers.supersuit.type, "http");
  assert.equal(JSON.parse(by("gemini").text).mcpServers.supersuit.httpUrl, "http://localhost:13641/mcp");
  assert.equal(by("claude-desktop").download, "/api/bridge/claude-desktop.mcpb");
  const desktop = JSON.parse(by("claude-desktop").text).mcpServers.supersuit;
  assert.deepEqual(desktop.args, ["/opt/supersuit/claude-code-plugin/supersuit-mcp.js"]);
  assert.deepEqual(desktop.env, { SUPERSUIT_URL: "http://localhost:13641", SUPERSUIT_TOKEN: "tok123" });
  assert.match(by("claude-code").more, /claude mcp add --transport http supersuit http:\/\/localhost:13641\/mcp --header "Authorization: Bearer tok123"/);
  assert.match(by("codex").text, /\[mcp_servers\.supersuit\]/);
  // before a token is made, a placeholder says where it goes
  assert.match(McpSetup.apps({}).find(a => a.id === "other").text, /Bearer YOUR-LINK-TOKEN/);
});

test("skills come as prompts: listed with their blanks as arguments, and filled in when asked for", async () => {
  const bridge = fakeBridge([tool("compare_documents")]);
  bridge.prompts = () => [
    { name: "compare", title: "Compare two documents", description: "What changed between two versions.", text: "Compare [older document] with [newer document] and cite #[Exhibit 1, Pg 2]." },
    { name: "next-steps", title: "What next", description: "", text: "What should I do next?" }
  ];
  const mcp = McpHttp.create({ bridge });
  const init = await mcp.post(req(rpc(1, "initialize", { clientInfo: { name: "x" } })), 1);
  assert.deepEqual(init.body.result.capabilities.prompts, { listChanged: true });
  const list = (await mcp.post(req(rpc(2, "prompts/list")), 1)).body.result.prompts;
  assert.deepEqual(list, [
    { name: "compare", title: "Compare two documents", description: "What changed between two versions.", arguments: [{ name: "older_document", description: "older document", required: false }, { name: "newer_document", description: "newer document", required: false }] },
    { name: "next-steps", title: "What next", description: "What next", arguments: [] }
  ]);
  const got = (await mcp.post(req(rpc(3, "prompts/get", { name: "compare", arguments: { older_document: "Exhibit 1" } })), 1)).body.result;
  assert.equal(got.messages[0].role, "user");
  assert.equal(got.messages[0].content.text, "Compare Exhibit 1 with [newer document] and cite #[Exhibit 1, Pg 2].");
  const none = (await mcp.post(req(rpc(4, "prompts/get", { name: "nope" })), 1)).body;
  assert.equal(none.error.code, -32602);
  assert.match(none.error.message, /pack of tools that is off/);
});

test("the bridge keeps a tab's prompts, cleaned, and forgets them when the tab says bye", () => {
  const bridge = ClaudeBridge.create();
  bridge.hello(1, { tools: [tool("list_documents")], prompts: [{ name: "next-steps", title: "Next", text: "What next?" }, { name: "Bad Name", text: "x" }, { name: "empty", text: " " }, { name: "next-steps", text: "again" }] });
  assert.deepEqual(bridge.prompts(1), [{ name: "next-steps", title: "Next", description: "", text: "What next?" }]);
  assert.deepEqual(bridge.prompts(2), []);
  bridge.bye(1);
  assert.deepEqual(bridge.prompts(1), []);
});

test("add_file is offered only when the tab takes files and the app is on this computer", async () => {
  const tools = [tool("list_documents"), { ...tool("receive_file", true), internal: true }];
  const names = async remoteAddress => {
    const mcp = McpHttp.create({ bridge: fakeBridge(tools) });
    return (await mcp.post({ body: rpc(1, "tools/list"), headers: {}, socket: { remoteAddress } }, 1)).body.result.tools.map(t => t.name);
  };
  assert.deepEqual(await names("127.0.0.1"), ["supersuit_status", "list_documents", "add_file"]);
  assert.deepEqual(await names("::ffff:127.0.0.1"), ["supersuit_status", "list_documents", "add_file"]);
  assert.deepEqual(await names("192.168.1.20"), ["supersuit_status", "list_documents"]);
  const mcp = McpHttp.create({ bridge: fakeBridge([tool("list_documents")]) });
  assert.deepEqual((await mcp.post({ body: rpc(1, "tools/list"), headers: {}, socket: { remoteAddress: "127.0.0.1" } }, 1)).body.result.tools.map(t => t.name), ["supersuit_status", "list_documents"]);
  // from elsewhere, asking for it anyway is refused before any path is looked at
  const far = McpHttp.create({ bridge: fakeBridge(tools) });
  const r = (await far.post({ body: rpc(2, "tools/call", { name: "add_file", arguments: { path: "/etc/hostname" } }), headers: {}, socket: { remoteAddress: "10.0.0.9" } }, 1)).body.result;
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /same computer/);
});

test("the app's own name goes to the tab with each call, cleaned", async () => {
  const bridge = ClaudeBridge.create();
  bridge.hello(1, { tools: [tool("list_documents")] });
  const mcp = McpHttp.create({ bridge });
  const sid = (await mcp.post(req(rpc(1, "initialize", { clientInfo: { name: "Cursor <b>v2</b>" } })), 1)).headers["Mcp-Session-Id"];
  const waiting = mcp.post(req(rpc(2, "tools/call", { name: "list_documents", arguments: {} }), { "mcp-session-id": sid }), 1);
  const call = await bridge.next(1, { wait: 1000 });
  assert.equal(call.name, "list_documents");
  assert.equal(call.app, "Cursor bv2/b");
  bridge.result(1, call.id, { documents: [] });
  await waiting;
  assert.equal(bridge.status(1).app, "Cursor bv2/b");
  assert.equal(ClaudeBridge.cleanApp("  claude-code  "), "claude-code");
  assert.equal(ClaudeBridge.cleanApp("x".repeat(90)).length, 40);
});

test("an event stream hears when the tools or the skills change, and nothing when they don't", async () => {
  const b = ClaudeBridge.create();
  const mcp = McpHttp.create({ bridge: b, watchMs: 10 });
  const got = [];
  const heard = n => new Promise(resolve => { const t = setInterval(() => { if (got.length >= n) { clearInterval(t); resolve(); } }, 5); });
  b.hello(1, { tools: [tool("read_it")], prompts: [{ name: "look", text: "Look.", tools: ["read_it"] }] });
  const stop = mcp.listen(1, null, m => got.push(m.method));
  await new Promise(r => setTimeout(r, 40));
  assert.deepEqual(got, [], "nothing changed");
  b.hello(1, { allowEdits: true, tools: [tool("read_it"), tool("change_it", true)], prompts: [{ name: "look", text: "Look.", tools: ["read_it"] }] });
  await heard(2);
  assert.deepEqual(got, ["notifications/tools/list_changed", "notifications/resources/list_changed"]);
  b.hello(1, { allowEdits: true, tools: [tool("read_it"), tool("change_it", true)], prompts: [] });
  await heard(3);
  assert.equal(got[2], "notifications/prompts/list_changed");
  // a read-only link doesn't hear about a tool it is never offered
  const quiet = [];
  const stopQuiet = mcp.listen(1, { readOnly: true }, m => quiet.push(m.method));
  b.hello(1, { allowEdits: true, tools: [tool("read_it"), tool("change_it", true), tool("change_more", true)], prompts: [] });
  await heard(5);
  assert.deepEqual(quiet, []);
  stop(); stopQuiet();
  b.hello(1, { tools: [] });
  await new Promise(r => setTimeout(r, 40));
  assert.equal(got.length, 5, "stopped");
});

// The version tools (#1484): what is running, and loading new code without a new sign-in
test("supersuit_version for any app; update_supersuit only for one on this computer whose link may change things", async () => {
  const asked = [];
  const update = {
    info: () => ({ version: "1.2.0", commit: "54c9e71", branch: "main", serverStale: true, supervised: true, behind: null }),
    check: async () => ({ version: "1.2.0", commit: "54c9e71", branch: "main", behind: 2, incoming: ["Inbox folder"], checkedAt: 1, supervised: true }),
    update: async want => { asked.push(want); return { restarting: true, summary: "The server is starting again with the new code." }; }
  };
  const post = (mcp, body, remoteAddress, bridgeLink) => mcp.post({ body, headers: {}, socket: { remoteAddress }, bridgeLink }, 1);
  const names = async (remoteAddress, bridgeLink) => (await post(McpHttp.create({ bridge: fakeBridge([tool("list_documents")]), update }), rpc(1, "tools/list"), remoteAddress, bridgeLink)).body.result.tools.map(t => t.name);
  assert.deepEqual(await names("127.0.0.1"), ["supersuit_status", "supersuit_version", "update_supersuit", "list_documents"]);
  assert.deepEqual(await names("192.168.1.20"), ["supersuit_status", "supersuit_version", "list_documents"]);
  assert.deepEqual(await names("127.0.0.1", { id: 1, name: "Reader", readOnly: true }), ["supersuit_status", "supersuit_version", "list_documents"]);

  const mcp = McpHttp.create({ bridge: fakeBridge([tool("list_documents")]), update });
  const text = async (name, args, from = "127.0.0.1") => (await post(mcp, rpc(2, "tools/call", { name, arguments: args }), from)).body.result;
  assert.match((await text("supersuit_version", {})).content[0].text, /v1\.2\.0, commit 54c9e71 on main.*older code than is on its computer.*restart by itself/);
  assert.match((await text("supersuit_version", { check: true })).content[0].text, /2 newer commits.*pull: true.*Inbox folder/);
  assert.match((await text("update_supersuit", { pull: true })).content[0].text, /starting again/);
  assert.deepEqual(asked, [{ pull: true }]);
  // from another computer it is refused before anything is asked of the server
  const far = McpHttp.create({ bridge: fakeBridge([tool("list_documents")]), update });
  const refused = (await post(far, rpc(3, "tools/call", { name: "update_supersuit", arguments: {} }), "10.0.0.9")).body.result;
  assert.strictEqual(refused.isError, true);
  assert.deepEqual(asked, [{ pull: true }]);
});
