// Watching an assistant work: a call in Recent calls (and its Activity entry) opens what it asked for and what it
// changed, with Show to go there; the agent view is a window of its own that shows each call as it happens.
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
  return { ask, close: () => child.kill() };
}

test("a call opens what it changed, and the agent view window shows calls as they happen", async ({ page, context }) => {
  await openApp(page);
  await page.evaluate(() => {
    caseData.exhibits = [{ id: "Exhibit 1", userDescription: "Lease", pages: [{ rawText: "STORAGE LEASE. Unit 14." }, { rawText: "Tenant must be given 30 days written notice before any sale." }] }];
    normalizeCaseData(); saveCaseState(); renderAll();
  });
  const token = await page.evaluate(async () => (await (await fetch("/api/bridge/token", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).json()).token);
  const client = mcp({ SUPERSUIT_URL: test.info().project.use.baseURL, SUPERSUIT_TOKEN: token });
  try {
    await client.ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude-code", version: "1" } });
    await page.locator("#settingsMenu > summary").click();
    await page.locator("#claudeCodeButton").click();
    await page.locator("#claudeCodeOn").check();
    await page.locator("#claudeCodeEdits").check();
    await expect.poll(async () => (await client.ask("tools/list")).result.tools.map(t => t.name)).toContain("add_timeline_event");

    // The window of its own, opened from the dialog
    const [view] = await Promise.all([context.waitForEvent("page"), page.locator("#claudeCodeBox .cc-watch").click()]);
    await expect(view.locator("#avNow")).toContainText("Nothing has been asked yet");

    const before = await page.evaluate(() => caseData.timeline.length);
    await client.ask("tools/call", { name: "read_pages", arguments: { document: "Exhibit 1", pages: [2] } });
    await client.ask("tools/call", { name: "add_timeline_event", arguments: { date: "2026-03-03", event: "The unit was emptied." } });
    expect(await page.evaluate(() => caseData.timeline.length)).toBe(before + 1);

    // The window: both calls, the page the first one read, the change of the second
    await expect(view.locator(".av-call")).toHaveCount(2);
    await expect(view.locator("#avNow")).toContainText("add timeline event");
    const added = view.locator(".av-call").first();
    await expect(added.locator("summary")).toContainText("1 change");
    await added.locator("summary").click();
    await expect(added.locator(".av-change")).toContainText("added");
    await expect(added.locator(".av-change")).toContainText("The unit was emptied.");
    await expect(added.locator("pre").first()).toContainText("2026-03-03");
    const read = view.locator(".av-call").nth(1);
    await read.locator("summary").click();
    await expect(view.locator("#avNow")).toContainText("read pages · Exhibit 1 · page 2");
    await expect(view.locator("#avNow .av-page")).toContainText("30 days written notice");
    await expect(read).toContainText("This call only reads.");

    // Recent calls: the call's name opens its details, and Show goes to the new fact on the workspace
    const row = page.locator("#claudeCodeBox .cc-call").first();
    await expect(row.locator(".cc-call-changes")).toContainText("added");
    await row.locator(".cc-call-open").click();
    const details = page.locator(".agent-call");
    await expect(details.locator(".agent-change")).toContainText("The unit was emptied.");
    await expect(details.locator(".agent-raw pre").first()).toContainText("2026-03-03");
    await details.locator(".agent-change .btn").click();
    await expect(details).toHaveCount(0);
    await expect(page.locator("#timelineList .action-highlight")).toContainText("The unit was emptied.");

    // Show pressed in the window does the same from there
    await page.evaluate(() => document.querySelectorAll(".action-highlight").forEach(el => el.classList.remove("action-highlight")));
    await added.locator("[data-show]").click();
    await expect(page.locator("#timelineList .action-highlight")).toContainText("The unit was emptied.");

    // The Activity entry made during the call opens the same details
    await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach(d => d.close()));
    const entry = page.locator("#agentLog .log-entry.is-call").first();
    if (await entry.count()) {
      await entry.evaluate(el => el.click());
      await expect(page.locator(".agent-call")).toBeVisible();
    }

    // A note from the assistant: in the window as its own words, and in the Activity panel; it changes nothing
    const said = await client.ask("tools/call", { name: "working_note", arguments: { note: "Checking the notice period against the lease.", about: "Exhibit 1, Pg 2" } });
    expect(said.result.isError).toBeFalsy();
    await expect(view.locator(".av-said")).toContainText("Checking the notice period against the lease.");
    await expect(view.locator("#avCount")).toHaveText("2 calls · 1 note");
    await expect(page.locator("#agentLog .log-entry").first()).toContainText("Checking the notice period");
    expect(await page.evaluate(() => caseData.timeline.length)).toBe(before + 1);
  } finally { client.close(); }
});
