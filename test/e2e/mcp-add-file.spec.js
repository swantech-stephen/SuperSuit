// Add a file from the assistant's side (#1444): the plugin's script reads a file on this computer and the open tab
// puts it through the same upload as a file dropped on the page. Off until the person turns it on.
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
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

test("a file named by path arrives as a document, only once the person allows it", async ({ page }) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "supersuit-files-"));
  fs.writeFileSync(path.join(dir, "lease-notes.txt"), "STORAGE LEASE NOTES\nUnit 14. Thirty days written notice before any sale.");
  fs.writeFileSync(path.join(dir, "call-log.txt"), "Mar 3: called the office, no answer.");
  fs.writeFileSync(path.join(dir, "program.exe"), "not a document");
  fs.writeFileSync(path.join(dir, ".secret.txt"), "hidden");
  await openApp(page);
  const base = test.info().project.use.baseURL;
  const token = await page.evaluate(async () => (await (await fetch("/api/bridge/token", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).json()).token);
  const client = mcp({ SUPERSUIT_URL: base, SUPERSUIT_TOKEN: token });
  const names = async () => (await client.ask("tools/list")).result.tools.map(t => t.name);
  const add = async args => { const r = (await client.ask("tools/call", { name: "add_file", arguments: args })).result; return { isError: !!r.isError, text: r.content[0].text }; };
  try {
    await client.ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude-code", version: "1" } });
    await page.locator("#settingsMenu > summary").click();
    await page.locator("#claudeCodeButton").click();
    await page.locator("#claudeCodeOn").check();
    await page.locator("#claudeCodeEdits").check();
    await expect(page.locator("#claudeCodeBox .cc-state")).toContainText("read and change");
    // Changes allowed but not files: no add_file, and asking for it says which switch
    expect(await names()).toContain("add_timeline_event");
    expect(await names()).not.toContain("add_file");
    expect(await names()).not.toContain("receive_file");
    const no = await add({ path: path.join(dir, "lease-notes.txt") });
    expect(no.isError).toBe(true);
    expect(no.text).toContain("Let it add and save files on this computer");
    expect(await page.evaluate(() => CaseDocs.exhibits(caseData).length)).toBe(0);

    await page.locator("#claudeCodeFiles").check();
    await expect(page.locator("#claudeCodeBox .cc-state")).toContainText("add and save files on this computer");
    await expect.poll(names).toContain("add_file");
    expect(await names()).not.toContain("receive_file");

    // One file: it is an exhibit with its text, added by the upload itself, and in History
    const one = await add({ path: path.join(dir, "lease-notes.txt") });
    expect(one.isError).toBe(false);
    expect(JSON.parse(one.text).files[0]).toMatchObject({ added: true, documents: [{ ref: "Exhibit 1", pages: 1 }] });
    expect(await page.evaluate(() => CaseDocs.exhibits(caseData)[0].pages[0].rawText)).toContain("Thirty days written notice");
    expect(await page.evaluate(() => (caseHistory && caseHistory.entries || []).map(e => e.label).join(" | "))).toMatch(/Claude Code: receive file/);
    await expect(page.locator("#claudeCodeBox .cc-calls")).toContainText("Added lease-notes.txt as Exhibit 1");

    // The folder: the other document comes in, the one already there isn't added twice, the rest is left out
    const folder = JSON.parse((await add({ path: dir })).text).files;
    const by = name => folder.find(f => f.file.endsWith(name));
    expect(by("call-log.txt")).toMatchObject({ added: true, documents: [{ ref: "Exhibit 2" }] });
    expect(by("lease-notes.txt")).toMatchObject({ added: false, already: "Exhibit 1" });
    expect(by("program.exe")).toBeUndefined();
    expect(by(".secret.txt")).toBeUndefined();
    expect(await page.evaluate(() => CaseDocs.exhibits(caseData).length)).toBe(2);

    // A PDF comes in with its pages, as discovery when asked
    const { PDFDocument } = require("pdf-lib");
    const pdf = await PDFDocument.create();
    pdf.addPage().drawText("RESPONSES TO INTERROGATORIES");
    pdf.addPage().drawText("Response 1: Denied.");
    fs.writeFileSync(path.join(dir, "responses.pdf"), await pdf.save());
    const disc = JSON.parse((await add({ path: path.join(dir, "responses.pdf"), as: "discovery" })).text).files[0];
    expect(disc).toMatchObject({ added: true, documents: [{ ref: "Discovery 1", pages: 2 }] });
    expect((await client.ask("resources/read", { uri: "supersuit://document/Discovery%201/page/2" })).result.contents[0].text).toContain("Response 1: Denied.");

    // Named outright, a hidden file or another kind of file is refused with the reason, and never read
    const bad = await add({ paths: [path.join(dir, ".secret.txt"), path.join(dir, "program.exe"), path.join(dir, "nope.pdf")] });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain("names that start with a dot");
    expect(bad.text).toContain("doesn't read .exe files");
    expect(bad.text).toContain("no file at that path");
    // the handover tool isn't the assistant's to call
    expect((await client.ask("tools/call", { name: "receive_file", arguments: { name: "x.txt", data: "eA==" } })).result.isError).toBe(true);
    expect(await page.evaluate(() => CaseDocs.exhibits(caseData).length)).toBe(2);

    // By address from this computer, the same tool is there
    const viaHttp = await (await fetch(`${base}/mcp`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) })).json();
    expect(viaHttp.result.tools.map(t => t.name)).toContain("add_file");

    // The other way: save a draft, the calendar and the chronology into a folder. Nothing in the case changes.
    const save = async args => { const r = (await client.ask("tools/call", { name: "save_file", arguments: args })).result; return { isError: !!r.isError, text: r.content[0].text }; };
    expect(await names()).toContain("save_file");
    expect(await names()).not.toContain("send_file");
    await page.evaluate(() => {
      createDraft("motion", "Motion to Compel", "<h2>MOTION TO COMPEL</h2><p>Plaintiff moves &amp; shows:</p><p>1. The requests were served.</p>");
      closeDraftEditor();
      caseData.timeline = [{ date: "Mar 3, 2026", event: 'He said "no", then left', status: "Admitted", response: "" }];
    });
    const out = path.join(dir, "out");
    fs.mkdirSync(out);
    const before = await page.evaluate(() => JSON.stringify([caseData.drafts.length, caseData.timeline, (caseData.history || []).length]));
    const html = await save({ what: "draft", draft: "compel", folder: out });
    expect(html.isError).toBe(false);
    expect(JSON.parse(html.text).saved).toBe(path.join(out, "Motion to Compel.html"));
    expect(fs.readFileSync(path.join(out, "Motion to Compel.html"), "utf8")).toContain("<h2>MOTION TO COMPEL</h2>");
    // the same again: a second file, the first untouched
    expect(JSON.parse((await save({ what: "draft", draft: "compel", format: "txt", folder: out })).text).saved).toBe(path.join(out, "Motion to Compel.txt"));
    expect(fs.readFileSync(path.join(out, "Motion to Compel.txt"), "utf8")).toBe("MOTION TO COMPEL\n\nPlaintiff moves & shows:\n\n1. The requests were served.\n");
    expect(JSON.parse((await save({ what: "draft", draft: "compel", folder: out })).text).saved).toBe(path.join(out, "Motion to Compel (2).html"));
    const csv = JSON.parse((await save({ what: "chronology", folder: out })).text).saved;
    expect(fs.readFileSync(csv, "utf8")).toContain('1,"Mar 3, 2026","He said ""no"", then left",Admitted,');
    // what can't be saved says why, and writes nothing
    expect((await save({ what: "draft", draft: "nothing like this", folder: out })).text).toContain("No draft has that title");
    expect((await save({ what: "draft", draft: "compel", folder: path.join(dir, "missing") })).text).toContain("There is no folder");
    expect((await save({ what: "draft", draft: "compel", folder: path.join(dir, ".hid") })).text).toContain("hidden folders");
    expect((await save({ what: "case", folder: out })).isError).toBe(true);
    expect(fs.readdirSync(out).sort()).toEqual(["Motion to Compel (2).html", "Motion to Compel.html", "Motion to Compel.txt", path.basename(csv)].sort());
    expect(await page.evaluate(() => JSON.stringify([caseData.drafts.length, caseData.timeline, (caseData.history || []).length]))).toBe(before);

    // Files off again: gone
    await page.locator("#claudeCodeFiles").uncheck();
    await expect.poll(names).not.toContain("add_file");
    expect(await names()).not.toContain("save_file");
    expect((await save({ what: "chronology", folder: out })).text).toContain("Let it add and save files on this computer");
  } finally { client.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
