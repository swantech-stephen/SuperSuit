// Use SuperSuit the way an AI app does, without your own data: starts SuperSuit on a throwaway folder with a demo
// matter open in a hidden browser tab, the Claude Code link on and changes allowed. Then either connect Claude Code's
// plugin to it, or call tools from the command line through the plugin's real script.
//
//   npm run dogfood                           start it (Ctrl+C stops it; it also stops by itself after --hours)
//   npm run dogfood -- --demo farm --port 13641 --hours 3
//   npm run dogfood -- --link                 also point ~/.supersuit/claude-code.json at it, so Claude Code's plugin
//                                             connects with no setup. Your own link file is put back when it stops.
//   npm run dogfood -- call whats_next '{"all":true}'     one tool call, answered as Claude would see it
//   npm run dogfood -- tools [words]                      the tools offered, or the ones whose name has the words
//   npm run dogfood -- eval "caseData.timeline.length"    run something in the tab
//   npm run dogfood -- shot screen.png                    a picture of the tab as it is now (what the person would see)
//
// Needs Playwright (npm install --no-save playwright @playwright/test). With E2E_LIB_DIR=<folder holding
// node_modules> the page's libraries come from local copies, for a machine with no internet (as in the browser tests).
// Nothing here touches ./data or a real matter: the server runs in a temporary folder (test/e2e/start-server.js).
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const REPO = path.join(__dirname, "..");
const STATE = path.join(os.tmpdir(), "supersuit-dogfood.json");
const argv = process.argv.slice(2);
const flag = (name, fallback) => { const i = argv.indexOf(`--${name}`); return i < 0 ? fallback : (argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : true); };
const readState = () => { try { return JSON.parse(fs.readFileSync(STATE, "utf8")); } catch { return null; } };

/** The plugin's own script, spoken to over stdio like Claude Code does */
function plugin(state) {
  const child = spawn(process.execPath, [path.join(REPO, "claude-code-plugin", "supersuit-mcp.js")], { env: { ...process.env, SUPERSUIT_URL: state.url, SUPERSUIT_TOKEN: state.token, HOME: path.join(os.tmpdir(), "no-home") } });
  let buf = "", seq = 0;
  const waiting = new Map();
  child.stdout.on("data", d => {
    buf += d;
    let at;
    while ((at = buf.indexOf("\n")) >= 0) {
      let msg; try { msg = JSON.parse(buf.slice(0, at)); } catch { msg = null; }
      buf = buf.slice(at + 1);
      if (msg && msg.id && waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); }
    }
  });
  const ask = (method, params) => new Promise(resolve => { const id = ++seq; waiting.set(id, resolve); child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); });
  return { ask, close: () => child.kill() };
}

async function client(run) {
  const state = readState();
  if (!state) { console.error("Nothing is running. Start it first: npm run dogfood"); process.exit(1); }
  const p = plugin(state);
  try {
    await p.ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude-code", version: "dogfood" } });
    await run(p, state);
  } finally { p.close(); }
}

async function start() {
  const { chromium } = require("playwright");
  const { routeExternal } = require("../test/e2e/helpers");
  const demo = String(flag("demo", "pigs"));
  const port = String(flag("port", "13641"));
  const hours = Number(flag("hours", 3)) || 3;
  const url = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, [path.join(REPO, "test", "e2e", "start-server.js")], { env: { ...process.env, E2E_PORT: port }, stdio: ["ignore", "inherit", "inherit"] });
  let browser = null, restore = null;
  const stop = async code => {
    try { fs.unlinkSync(STATE); } catch {}
    if (restore) restore();
    if (browser) await browser.close().catch(() => {});
    server.kill();
    process.exit(code);
  };
  process.on("SIGINT", () => stop(0));
  process.on("SIGTERM", () => stop(0));
  server.on("exit", () => { console.error("The server stopped."); stop(1); });

  for (let i = 0; i < 60; i++) { try { if ((await fetch(`${url}/login.html`)).ok) break; } catch {} await new Promise(r => setTimeout(r, 500)); }
  browser = await chromium.launch();
  const ctx = await browser.newContext({ baseURL: url });
  await routeExternal(ctx);
  const page = await ctx.newPage();
  page.on("pageerror", e => console.log("PAGE ERROR", e.message));
  page.on("console", m => { if (m.type() === "error" && !/Failed to load resource|net::ERR_/.test(m.text())) console.log("CONSOLE", m.text().slice(0, 300)); });
  await page.goto("/login.html");
  const post = (u, b) => page.evaluate(async ([u, b]) => (await fetch(u, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) })).status, [u, b]);
  const account = { email: "dogfood@example.test", password: "Dogfood-pass-12345!" };
  await post("/api/auth/register", account);
  await post("/api/auth/login", account);
  await page.goto("/");
  await page.waitForFunction(() => window.caseStateLoaded === true, null, { timeout: 30000 });
  const opened = await page.evaluate(id => {
    const d = DemoCases.DEMO_CASES[id];
    if (!d) return { error: `No demo "${id}". There are: ${Object.keys(DemoCases.DEMO_CASES).join(", ")}.` };
    caseData = freshDemoCase(d.data);   // as the Demos menu opens it: dated from today, with its everyday records
    caseData.isSample = false;
    normalizeCaseData(); saveCaseState(); renderAll();
    return { title: (document.getElementById("matterTitle") || {}).textContent || id };
  }, demo);
  if (opened.error) { console.error(opened.error); return stop(1); }
  const made = await page.evaluate(async () => (await fetch("/api/bridge/token", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).json());
  await page.locator("#settingsMenu > summary").click();
  await page.locator("#claudeCodeButton").click();
  await page.locator("#claudeCodeOn").check();
  await page.locator("#claudeCodeEdits").check();
  const files = page.locator("#claudeCodeFiles");
  if (await files.count()) await files.check();
  const cmd = path.join(os.tmpdir(), `supersuit-dogfood-${port}.cmd`), out = path.join(os.tmpdir(), `supersuit-dogfood-${port}.out`);
  fs.writeFileSync(STATE, JSON.stringify({ url, token: made.token, demo, cmd, out, pid: process.pid }, null, 2), { mode: 0o600 });

  if (flag("link", false)) {
    // Claude Code's plugin reads ~/.supersuit/claude-code.json: point it here, and put the person's own back after
    const dir = path.join(os.homedir(), ".supersuit"), file = path.join(dir, "claude-code.json");
    const had = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ url, token: made.token }, null, 2), { mode: 0o600 });
    restore = () => { try { if (had == null) fs.unlinkSync(file); else fs.writeFileSync(file, had, { mode: 0o600 }); } catch {} };
    console.log(`Claude Code's plugin now connects here (${file}); your own link is put back when this stops.`);
  }
  console.log(`READY  ${opened.title.trim()}  at ${url}  (${(await page.locator("#claudeCodeBox .cc-state").innerText()).trim()})`);
  console.log(`Try:   npm run dogfood -- call whats_next`);

  // "eval" from another terminal: an expression written to a file is run in the tab and answered in another
  setInterval(async () => {
    if (!fs.existsSync(cmd)) return;
    const js = fs.readFileSync(cmd, "utf8");
    fs.unlinkSync(cmd);
    let answer;
    const shot = /^\/\/shot (.+)$/.exec(js.trim());
    if (shot) { try { await page.screenshot({ path: shot[1] }); answer = `Saved ${shot[1]}`; } catch (e) { answer = `ERROR ${e.message}`; } }
    else try { answer = JSON.stringify(await page.evaluate(js), null, 1); } catch (e) { answer = `ERROR ${e.message}`; }
    fs.writeFileSync(out, answer === undefined ? "undefined" : answer);
  }, 300);
  setTimeout(() => { console.log(`Stopping after ${hours} hours.`); stop(0); }, hours * 3600 * 1000);
}

(async () => {
  const [what, ...rest] = argv.filter((a, i) => !a.startsWith("--") && !(argv[i - 1] || "").match(/^--(demo|port|hours)$/));
  if (what === "call") {
    const [name, json] = rest;
    if (!name) { console.error('Which tool? npm run dogfood -- call whats_next \'{"all":true}\''); process.exit(1); }
    let args = {};
    try { args = json ? JSON.parse(json) : {}; } catch { console.error("The arguments aren't valid JSON."); process.exit(1); }
    await client(async p => {
      const res = await p.ask("tools/call", { name, arguments: args });
      const text = res.error ? `ERROR ${res.error.message}` : (res.result.content || []).map(c => c.text).join("\n");
      console.log(res.result && res.result.isError ? `[the tool answered with an error]\n${text}` : text);
    });
  } else if (what === "tools") {
    await client(async p => {
      const all = (await p.ask("tools/list")).result.tools;
      const want = rest.map(w => w.toLowerCase());
      const hits = all.filter(t => want.every(w => t.name.includes(w) || (t.description || "").toLowerCase().includes(w)));
      hits.slice(0, 80).forEach(t => console.log(`${t.name}  ${String(t.description || "").replace(/\s+/g, " ").slice(0, 110)}`));
      console.log(`${hits.length} of ${all.length} tools`);
    });
  } else if (what === "eval" || what === "shot") {
    const state = readState();
    if (!state) { console.error("Nothing is running. Start it first: npm run dogfood"); process.exit(1); }
    if (what === "shot" && !rest[0]) { console.error("Where to save it? npm run dogfood -- shot screen.png"); process.exit(1); }
    try { fs.unlinkSync(state.out); } catch {}
    fs.writeFileSync(state.cmd, what === "shot" ? `//shot ${path.resolve(rest[0])}` : rest.join(" "));
    for (let i = 0; i < 100 && !fs.existsSync(state.out); i++) await new Promise(r => setTimeout(r, 100));
    console.log(fs.existsSync(state.out) ? fs.readFileSync(state.out, "utf8") : "No answer: is it still running?");
  } else await start();
})();
