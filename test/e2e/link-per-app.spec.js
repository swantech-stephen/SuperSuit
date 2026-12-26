// A link of its own for one app (#1445): its own token and name, read only if the person says so, and removing it
// leaves the others working.
const { spawn } = require("child_process");
const path = require("path");
const { test, expect, openApp } = require("./helpers");

function mcp(env) {
  const child = spawn(process.execPath, [path.join(__dirname, "..", "..", "claude-code-plugin", "supersuit-mcp.js")], { env: { ...process.env, ...env, HOME: "/nonexistent" } });
  let buf = "", seq = 0;
  const waiting = new Map();
  child.stdout.on("data", d => {
    buf += d;
    let at;
    while ((at = buf.indexOf("\n")) >= 0) {
      const msg = JSON.parse(buf.slice(0, at)); buf = buf.slice(at + 1);
      if (msg.id && waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); }
    }
  });
  const ask = (method, params) => new Promise(resolve => { const id = ++seq; waiting.set(id, resolve); child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); });
  const call = async (name, args = {}) => { const r = (await ask("tools/call", { name, arguments: args })).result; return { isError: !!r.isError, text: r.content[0].text }; };
  return { ask, call, names: async () => (await ask("tools/list")).result.tools.map(t => t.name), close: () => child.kill() };
}

test("one app gets a read-only link of its own; removing it leaves the other apps connected", async ({ page }) => {
  await openApp(page);
  const base = test.info().project.use.baseURL;
  await page.locator("#settingsMenu > summary").click();
  await page.locator("#claudeCodeButton").click();
  const box = page.locator("#claudeCodeBox");
  await box.locator("#claudeCodeOn").check();
  await box.locator("#claudeCodeEdits").check();
  await expect(box.locator(".cc-state")).toContainText("read and change");
  await box.locator(".cc-apps > summary").click();
  await expect(box.locator(".cc-links")).toContainText("None yet");

  // A read-only link for Cursor: the text to paste carries its token, shown once
  await box.locator("#claudeCodeApp").selectOption("cursor");
  await box.locator("#claudeLinkName").fill("Cursor");
  await box.locator("#claudeLinkReadOnly").check();
  await box.getByRole("button", { name: "Make a link", exact: true }).click();
  await expect(box.locator(".cc-link")).toContainText("Cursor");
  await expect(box.locator(".cc-link")).toContainText("read only");
  await expect(box.locator(".cc-own-note")).toContainText("Cursor");
  const cursorToken = JSON.parse(await box.locator(".cc-app-text").innerText()).mcpServers.supersuit.headers.Authorization.replace("Bearer ", "");
  expect(cursorToken).toMatch(/^[\w-]{20,}$/);
  // the same name again is refused
  await box.locator("#claudeLinkName").fill("cursor");
  await box.getByRole("button", { name: "Make a link", exact: true }).click();
  await expect(box.locator(".cc-link-error")).toContainText("already a link called");
  // A second link that follows the switches
  await box.locator("#claudeLinkName").fill("Desk app");
  await box.locator("#claudeLinkReadOnly").uncheck();
  await box.getByRole("button", { name: "Make a link", exact: true }).click();
  await expect(box.locator(".cc-link")).toHaveCount(2);
  const deskToken = JSON.parse(await box.locator(".cc-app-text").innerText()).mcpServers.supersuit.headers.Authorization.replace("Bearer ", "");
  expect(deskToken).not.toBe(cursorToken);

  // SUPERSUIT_TOOLS=all: every tool listed, so the lists can be compared
  const cursor = mcp({ SUPERSUIT_URL: base, SUPERSUIT_TOKEN: cursorToken, SUPERSUIT_TOOLS: "all" });
  const desk = mcp({ SUPERSUIT_URL: base, SUPERSUIT_TOKEN: deskToken, SUPERSUIT_TOOLS: "all" });
  try {
    for (const c of [cursor, desk]) await c.ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "some-client", version: "1" } });
    // Read only: told so, offered no tool that changes the case, and refused one asked for by name
    expect((await cursor.call("supersuit_status")).text).toContain("read");
    expect((await cursor.call("supersuit_status")).text).not.toContain("read and change");
    const offered = await cursor.names();
    expect(offered).toContain("get_case_overview");
    expect(offered).not.toContain("add_timeline_event");
    const refused = await cursor.call("add_timeline_event", { date: "Mar 3, 2026", event: "From a read-only link" });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("read only");
    expect(await page.evaluate(() => (caseData.timeline || []).some(t => /read-only link/.test(t.event)))).toBe(false);
    // Its read shows in the tab under the link's own name
    expect((await cursor.call("get_case_overview")).isError).toBe(false);
    await expect(box.locator(".cc-calls")).toContainText("Cursor");
    // The other link changes the case, under its name, in History
    expect(await desk.names()).toContain("add_timeline_event");
    expect((await desk.call("add_timeline_event", { date: "Mar 4, 2026", event: "From the desk app" })).isError).toBe(false);
    expect(await page.evaluate(() => (caseData.timeline || []).some(t => t.event === "From the desk app"))).toBe(true);
    await expect(box.locator(".cc-calls")).toContainText("Desk app");
    // Undo beside that call puts the case back, and says so; a read has no Undo
    expect((await desk.call("add_timeline_event", { date: "Mar 5, 2026", event: "A second one" })).isError).toBe(false);
    await expect(box.locator(".cc-call-undo")).toHaveCount(2);
    await box.locator(".cc-call", { hasText: "From the desk app" }).locator(".cc-call-undo").click();
    await expect.poll(() => page.evaluate(() => (caseData.timeline || []).map(t => t.event))).toEqual([]);
    await expect(box.locator(".cc-call-undo")).toHaveCount(0);
    await expect(box.locator(".cc-call", { hasText: "A second one" })).toContainText("undone");
    await expect(box.locator(".cc-call", { hasText: "From the desk app" })).toContainText("undone");
    // By address too: the read-only token is read only there
    const viaAddress = await page.evaluate(async token => {
      const r = await fetch("/mcp", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "add_timeline_event", arguments: { date: "x", event: "By address" } } }) });
      return (await r.json()).result;
    }, cursorToken);
    expect(viaAddress.isError).toBe(true);
    expect(viaAddress.content[0].text).toContain("read only");

    // Remove Cursor's link: its token stops, the desk app carries on
    await box.getByRole("button", { name: "Remove the link Cursor" }).click();
    await expect(box.locator(".cc-link")).toHaveCount(1);
    expect((await cursor.call("get_case_overview")).text).toContain("not valid any more");
    expect((await desk.call("get_case_overview")).isError).toBe(false);
    // and the list is still there after the window is opened again
    await page.getByRole("button", { name: "Close" }).click();
    await page.locator("#settingsMenu > summary").click();
    await page.locator("#claudeCodeButton").click();
    await page.locator("#claudeCodeBox .cc-apps > summary").click();
    await expect(page.locator("#claudeCodeBox .cc-link")).toContainText("Desk app");
    await expect(page.locator("#claudeCodeBox .cc-own-note")).toHaveCount(0);
    if (process.env.SHOT) { await page.locator("#claudeCodeBox .cc-heading").first().scrollIntoViewIfNeeded(); await page.screenshot({ path: process.env.SHOT }); }
  } finally { cursor.close(); desk.close(); }
});
