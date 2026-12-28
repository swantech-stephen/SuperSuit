// Connect any AI app by address (#1442): /mcp on the SuperSuit server speaks MCP over HTTP with the link token,
// and the open tab runs the tools, as with the Claude Code plugin. The window gives the text to paste per app.
const { test, expect, openApp } = require("./helpers");

test("an app with only the address and the token reads the case, and changes it once allowed", async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    caseData.caseInfo = { ...(caseData.caseInfo || {}), plaintiff: "Avery Stone", defendant: "Harbor Storage LLC" };
    caseData.exhibits = [{ id: "Exhibit 1", userDescription: "Lease", pages: [{ rawText: "STORAGE LEASE. Unit 14." }, { rawText: "Tenant must be given 30 days written notice before any sale." }] }];
    normalizeCaseData(); saveCaseState(); renderAll();
  });
  const base = test.info().project.use.baseURL;
  let sid = "";
  let token = "";
  const mcp = async (method, params, id = 1) => {
    const res = await fetch(`${base}/mcp`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(sid ? { "Mcp-Session-Id": sid } : {}) },
      body: JSON.stringify({ jsonrpc: "2.0", ...(id ? { id } : {}), method, params }) });
    if (res.headers.get("mcp-session-id")) sid = res.headers.get("mcp-session-id");
    return { status: res.status, body: res.status === 202 ? null : await res.json() };
  };
  // no token, or a wrong one: nothing
  expect((await mcp("tools/list")).status).toBe(401);
  token = "not-a-token";
  expect((await mcp("tools/list")).status).toBe(401);

  // The window: make a token, pick an app, and the text to paste has the address and the token in it
  await page.locator("#settingsMenu > summary").click();
  await page.locator("#claudeCodeButton").click();
  await page.locator("#claudeCodeBox button", { hasText: "Make a link token" }).click();
  await expect(page.locator("#claudeCodeBox .cc-env")).toContainText("SUPERSUIT_TOKEN=");
  await page.locator("#claudeCodeBox .cc-apps > summary").click();
  await page.locator("#claudeCodeApp").selectOption("cursor");
  const setup = JSON.parse(await page.locator("#claudeCodeBox .cc-app-text").innerText());
  expect(setup.mcpServers.supersuit.url).toMatch(/\/mcp$/);
  token = setup.mcpServers.supersuit.headers.Authorization.replace("Bearer ", "");
  await page.locator("#claudeCodeApp").selectOption("claude-desktop");
  expect(JSON.parse(await page.locator("#claudeCodeBox .cc-app-text").innerText()).mcpServers.supersuit.args[0]).toMatch(/supersuit-mcp\.js$/);
  // Claude Desktop's one-click install (#1453): the extension file downloads, and is a zip with the manifest first
  const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#claudeCodeBox .cc-app-download").click()]);
  expect(download.suggestedFilename()).toBe("supersuit.mcpb");
  const bytes = require("fs").readFileSync(await download.path());
  expect(bytes.slice(0, 2).toString()).toBe("PK");
  expect(bytes.includes(Buffer.from("manifest.json"))).toBe(true);
  expect(bytes.includes(Buffer.from("server/supersuit-mcp.js"))).toBe(true);

  // Link off: the app connects but gets only the status tool
  const init = await mcp("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "cursor", version: "1" } });
  expect(init.body.result.serverInfo.name).toBe("supersuit");
  expect(sid).toMatch(/^[0-9a-f]{32}$/);
  expect((await mcp("notifications/initialized", undefined, 0)).status).toBe(202);
  expect((await mcp("tools/list")).body.result.tools.map(t => t.name)).toEqual(["supersuit_status", "supersuit_version", "supersuit_problems", "update_supersuit"]);   // the version tools need no tab (#1484)

  // Link on, read-only
  await page.locator("#claudeCodeOn").check();
  await expect(page.locator("#claudeCodeBox .cc-state")).toContainText("can read the case");
  let names = (await mcp("tools/list")).body.result.tools.map(t => t.name);
  expect(names).toContain("get_case_overview");
  expect(names).toContain("find_tools");
  expect((await mcp("tools/call", { name: "get_case_overview", arguments: {} })).body.result.content[0].text).toContain("Harbor Storage LLC");
  expect((await mcp("resources/read", { uri: "supersuit://document/Exhibit%201/page/2" })).body.result.contents[0].text).toContain("30 days written notice");
  const refused = await mcp("tools/call", { name: "call_tool", arguments: { name: "add_timeline_event", arguments: { event: "x" } } });
  expect(refused.body.result.isError).toBe(true);
  expect(await page.evaluate(() => (caseData.timeline || []).length)).toBe(0);
  // Read-only is enough to point (#1496): the app opens a page on the person's screen, and can see it is open
  const shown = await mcp("tools/call", { name: "call_tool", arguments: { name: "show_on_screen", arguments: { page: "Exhibit 1, Pg 2" } } });
  expect(shown.body.result.isError).toBeFalsy();
  await expect(page.locator("dialog.page-viewer .pv-label")).toContainText("Exhibit 1, Pg 2");
  expect((await mcp("tools/call", { name: "call_tool", arguments: { name: "look_at_screen", arguments: {} } })).body.result.content[0].text).toContain("Exhibit 1, Pg 2");
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog.page-viewer")).toHaveCount(0);

  // Changes allowed: the fact is added by the same tool, and History has it
  await page.locator("#claudeCodeEdits").check();
  await expect(page.locator("#claudeCodeBox .cc-state")).toContainText("read and change");
  const added = await mcp("tools/call", { name: "call_tool", arguments: { name: "add_timeline_event", arguments: { date: "Mar 3, 2026", event: "Harbor sold the unit's contents.", exhibits: [{ exhibitId: "Exhibit 1", page: 2 }] } } });
  expect(added.body.result.isError).toBeFalsy();
  expect(await page.evaluate(() => caseData.timeline.map(e => e.event))).toEqual(["Harbor sold the unit's contents. #[Exhibit 1, Pg 2]"]);
  await expect(page.locator("#claudeCodeBox .cc-calls")).toContainText("add_timeline_event");
  // Which app did it (#1445): beside the call, in the state line, and in History's entry
  await expect(page.locator("#claudeCodeBox .cc-call", { hasText: "add_timeline_event" }).first()).toContainText("cursor ·");
  await expect(page.locator("#claudeCodeBox .cc-state")).toContainText("Last call from cursor.");
  expect(await page.evaluate(() => (caseHistory && caseHistory.entries || []).map(e => e.label).join(" | "))).toMatch(/cursor: add timeline event/);

  // A real client: the official MCP SDK over streamable HTTP, as Cursor and the others use it
  const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
  const { StreamableHTTPClientTransport } = require("@modelcontextprotocol/sdk/client/streamableHttp.js");
  const client = new Client({ name: "sdk-check", version: "1.0.0" });
  // the client's event stream: it hears when the person turns the change switch (#1457)
  const { ToolListChangedNotificationSchema } = require("@modelcontextprotocol/sdk/types.js");
  let changed = 0;
  client.setNotificationHandler(ToolListChangedNotificationSchema, () => { changed++; });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  expect(client.getServerVersion().name).toBe("supersuit");
  expect((await client.listTools()).tools.map(t => t.name)).toContain("call_tool");
  expect((await client.callTool({ name: "get_timeline", arguments: {} })).content[0].text).toContain("Harbor sold");
  expect((await client.listResources()).resources.map(r => r.name)).toEqual(["Exhibit 1"]);
  expect((await client.readResource({ uri: "supersuit://document/Exhibit%201" })).contents[0].text).toContain("STORAGE LEASE");
  const offeredBefore = (await client.callTool({ name: "supersuit_status", arguments: {} })).content[0].text;
  await page.evaluate(() => setClaudeCodeEdits(false));
  await expect.poll(() => changed, { timeout: 15000 }).toBeGreaterThan(0);
  expect((await client.callTool({ name: "supersuit_status", arguments: {} })).content[0].text).not.toBe(offeredBefore);
  await client.close();

  // Without asking for a stream there is nothing to read; ending the session
  const get = await fetch(`${base}/mcp`, { headers: { Authorization: `Bearer ${token}` } });
  expect(get.status).toBe(405);
  expect((await fetch(`${base}/mcp`, { method: "DELETE", headers: { Authorization: `Bearer ${token}`, "Mcp-Session-Id": sid } })).status).toBe(204);
});
