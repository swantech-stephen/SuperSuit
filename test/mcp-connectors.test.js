// Connectors (#1450): outside MCP servers SuperSuit's own assistant may use. The shared rules, the small client,
// and the server's keeping, listing and calling, against a stand-in MCP server reached through an injected fetch.
const test = require("node:test");
const assert = require("node:assert");
const McpConnectors = require("../modules/mcp-connectors");
const Server = require("../modules/mcp-connectors-server");

/** A stand-in MCP server as a fetch: two tools, one read-only; answers lists as JSON and calls as an event stream */
function standIn({ key = "Bearer k1" } = {}) {
  const seen = [];
  const fetch = async (url, init) => {
    const msg = JSON.parse(init.body);
    seen.push({ url, method: msg.method, params: msg.params, auth: init.headers.Authorization, session: init.headers["Mcp-Session-Id"] });
    const headers = { "content-type": "application/json", "mcp-session-id": "s1" };
    const res = (status, body, h = headers) => ({ ok: status < 400, status, headers: { get: k => h[k.toLowerCase()] || null }, text: async () => body });
    if (key && init.headers.Authorization !== key) return res(401, "{}");
    if (msg.id === undefined) return res(202, "");
    const reply = result => JSON.stringify({ jsonrpc: "2.0", id: msg.id, result });
    if (msg.method === "initialize") return res(200, reply({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "stand-in", version: "1" } }));
    if (msg.method === "tools/list") return res(200, reply({ tools: [
      { name: "look-up", description: "Looks a name up.", inputSchema: { type: "object", properties: { name: { type: "string" } } }, annotations: { readOnlyHint: true } },
      { name: "send_letter", description: "Sends a letter.", inputSchema: { type: "object", properties: {} } } ] }));
    if (msg.method === "tools/call") {
      const body = `event: message\ndata: ${reply({ content: [{ type: "text", text: `${msg.params.name}: ${JSON.stringify(msg.params.arguments)}` }, { type: "image", data: "…" }] })}\n\n`;
      return res(200, body, { ...headers, "content-type": "text/event-stream" });
    }
    return res(200, JSON.stringify({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "Method not found" } }));
  };
  return { fetch, seen };
}
const memory = () => { const m = new Map(); return { get: async u => m.get(u) || [], set: async (u, l) => { m.set(u, l); }, m }; };

test("what the person types is checked, and the key is never sent back to the page", () => {
  const ok = McpConnectors.clean({ name: "  My  Calendar ", url: "https://cal.example/mcp", headerName: "Authorization", headerValue: "Bearer k1" });
  assert.deepEqual(ok.connector, { id: "my_calendar", name: "My Calendar", url: "https://cal.example/mcp", headerName: "Authorization", headerValue: "Bearer k1", on: true, act: false });
  assert.deepEqual(McpConnectors.forPage(ok.connector), { id: "my_calendar", name: "My Calendar", url: "https://cal.example/mcp", headerName: "Authorization", hasKey: true, signedIn: false, on: true, act: false });
  assert.match(McpConnectors.clean({ name: "", url: "https://x" }).error, /name/);
  assert.match(McpConnectors.clean({ name: "x", url: "not an address" }).error, /web address/);
  assert.match(McpConnectors.clean({ name: "x", url: "file:///etc/passwd" }).error, /http/);
  assert.match(McpConnectors.clean({ name: "x", url: "https://x", headerName: "Bad Header" }).error, /letters, digits and hyphens/);
  assert.match(McpConnectors.clean({ name: "x", url: "https://x", headerName: "A", headerValue: "a\r\nX-Evil: 1" }).error, /one line/);
  assert.match(McpConnectors.clean({ name: "my calendar", url: "https://y" }, [ok.connector]).error, /already a connector/);
  assert.equal(McpConnectors.slug("911 Records!"), "c911_records");
});

test("a connector's tools are named for it; one that may act is offered only when the person lets it", () => {
  const tools = [{ name: "look-up", description: "Looks  a name up.", annotations: { readOnlyHint: true } }, { name: "send_letter", description: "Sends." }, { name: "" }, { name: "look up", annotations: { readOnlyHint: true } }];
  const quiet = McpConnectors.offered({ id: "cal", name: "Cal", act: false }, tools);
  assert.deepEqual(quiet.map(t => [t.name, t.tool, t.readOnly]), [["cal__look_up", "look-up", true]]);
  assert.equal(quiet[0].description, "[Cal, a connector outside SuperSuit] Looks a name up.");
  assert.deepEqual(McpConnectors.offered({ id: "cal", name: "Cal", act: true }, tools).map(t => t.name), ["cal__look_up", "cal__send_letter"]);
});

test("replies: text is kept, other content is named, long text is cut, an event stream is read", () => {
  assert.deepEqual(McpConnectors.resultText({ content: [{ type: "text", text: "a" }, { type: "image" }, { type: "text", text: "b" }] }), { text: "a\n[image content left out]\nb", isError: false });
  assert.deepEqual(McpConnectors.resultText({ content: [], structuredContent: { n: 1 }, isError: true }), { text: "{\n \"n\": 1\n}", isError: true });
  assert.equal(McpConnectors.resultText({}).text, "(no text came back)");
  assert.match(McpConnectors.resultText({ content: [{ type: "text", text: "x".repeat(40000) }] }).text, /cut at 30000 characters\)$/);
  assert.deepEqual(McpConnectors.parseReply("event: message\r\ndata: {\"jsonrpc\":\"2.0\",\"method\":\"notifications/progress\"}\r\n\r\ndata: {\"jsonrpc\":\"2.0\",\"id\":4,\"result\":{\"ok\":1}}\r\n\r\n", "text/event-stream; charset=utf-8", 4).result, { ok: 1 });
  assert.equal(McpConnectors.parseReply("<html>", "text/html", 1), null);
  assert.deepEqual(McpConnectors.parseReply("[{\"id\":1,\"result\":1},{\"id\":2,\"result\":2}]", "application/json", 2).result, 2);
});

test("the server keeps connectors, lists their tools, and calls one with the saved key", async () => {
  const s = standIn();
  const store = memory();
  const srv = Server.create({ store, fetch: s.fetch });
  const added = await srv.save(1, { name: "Records", url: "https://records.example/mcp", headerName: "Authorization", headerValue: "Bearer k1" });
  assert.deepEqual(added.connector, { id: "records", name: "Records", url: "https://records.example/mcp", headerName: "Authorization", hasKey: true, signedIn: false, on: true, act: false });
  assert.deepEqual(await srv.list(2), [], "another person's list is their own");
  assert.deepEqual(await srv.test(1, "records"), { ok: true, tools: 2, readOnly: 1, names: ["look-up", "send_letter"] });
  const offered = await srv.tools(1);
  assert.deepEqual(offered.tools.map(t => t.name), ["records__look_up"]);
  assert.deepEqual(offered.problems, []);
  const before = s.seen.length;
  await srv.tools(1);
  assert.equal(s.seen.length, before, "the tool list is kept for a minute");

  const got = await srv.call(1, "records__look_up", { name: "Harbor Storage" });
  assert.deepEqual(got, { text: "look-up: {\"name\":\"Harbor Storage\"}\n[image content left out]", isError: false, connector: "Records", tool: "look-up" });
  const sent = s.seen.filter(x => x.method === "tools/call");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].auth, "Bearer k1");
  assert.equal(sent[0].session, "s1");

  // a tool that may act: refused until the person lets this connector act, and nothing is sent
  const refused = await srv.call(1, "records__send_letter", {});
  assert.match(refused.error, /isn't allowed to act/);
  assert.equal(s.seen.filter(x => x.method === "tools/call").length, 1);
  await srv.save(1, { id: "records", name: "Records", url: "https://records.example/mcp", headerName: "Authorization", act: true });
  assert.equal(store.m.get(1)[0].headerValue, "Bearer k1", "saving without typing the key again keeps it");
  assert.deepEqual((await srv.tools(1)).tools.map(t => t.name), ["records__look_up", "records__send_letter"]);
  assert.equal((await srv.call(1, "records__send_letter", {})).text.startsWith("send_letter"), true);

  // off: nothing offered, nothing callable; removed: gone
  await srv.save(1, { id: "records", name: "Records", url: "https://records.example/mcp", headerName: "Authorization", on: false });
  assert.deepEqual((await srv.tools(1)).tools, []);
  assert.match((await srv.call(1, "records__look_up", {})).error, /No connector offers/);
  assert.deepEqual(await srv.remove(1, "records"), { ok: true });
  assert.match((await srv.remove(1, "records")).error, /No connector/);
});

test("a wrong key, an address that isn't MCP, offline mode and a local address are each said plainly", async () => {
  const s = standIn();
  const srv = Server.create({ store: memory(), fetch: s.fetch });
  await srv.save(1, { name: "Bad key", url: "https://a.example/mcp", headerName: "Authorization", headerValue: "Bearer wrong" });
  assert.match((await srv.test(1, "bad_key")).error, /refused the request \(401\)\. Check its header name and key/);
  assert.deepEqual((await srv.tools(1)).problems.map(p => p.connector), ["Bad key"]);

  const html = Server.create({ store: memory(), fetch: async () => ({ ok: true, status: 200, headers: { get: () => "text/html" }, text: async () => "<html>" }) });
  await html.save(1, { name: "Site", url: "https://site.example/" });
  assert.match((await html.test(1, "site")).error, /Is that address an MCP server\?/);

  const off = Server.create({ store: memory(), fetch: async () => { const e = new Error("Offline mode is on, so SuperSuit didn't connect to far.example."); e.offline = true; throw e; } });
  await off.save(1, { name: "Far", url: "https://far.example/mcp" });
  assert.match((await off.test(1, "far")).error, /Offline mode is on/);

  const local = Server.create({ store: memory(), fetch: s.fetch });
  assert.match((await local.save(1, { name: "Mine", url: "http://192.168.1.9:8080/mcp" })).error, /only from the computer SuperSuit runs on/);
  assert.match((await local.save(1, { name: "Mine", url: "http://localhost:8080/mcp" })).error, /only from the computer/);
  assert.equal((await local.save(1, { name: "Mine", url: "http://localhost:8080/mcp" }, { localOk: true })).connector.id, "mine");
  for (let i = 0; i < McpConnectors.MAX_CONNECTORS; i++) await local.save(2, { name: `c ${i}`, url: "https://x.example/mcp" });
  assert.match((await local.save(2, { name: "one more", url: "https://x.example/mcp" })).error, /up to 12 connectors/);
});
