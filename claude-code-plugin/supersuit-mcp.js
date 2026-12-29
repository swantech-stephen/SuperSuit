#!/usr/bin/env node
// SuperSuit for Claude Code (#612): an MCP server (stdio, no dependencies) that offers Claude Code the tools of the
// SuperSuit case open in your browser. Each call goes to the SuperSuit server, the open tab runs it with SuperSuit's
// own tools (the same ones its chat assistant and buttons use), and the result comes back here.
//
// Where SuperSuit is and how to sign in: SUPERSUIT_URL and SUPERSUIT_TOKEN, or ~/.supersuit/claude-code.json, which
// SuperSuit writes when you press "Make a link token" (AI settings → Claude Code) on the same computer.
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");

const VERSION = "1.0.0";
// Settings are read under SuperSuit's name first, then under the project's earlier name (OPENCASE_…, ~/.opencase),
// so a setup made before the rename keeps working
// A value an app left as an unfilled placeholder ("${user_config.token}") counts as not set
const envValue = v => (v && !/^\$\{.*\}$/.test(v) ? v : "");
const env = name => envValue(process.env[`SUPERSUIT_${name}`]) || envValue(process.env[`OPENCASE_${name}`]) || "";
const MAX_TEXT = Number(env("MAX_RESULT_CHARS")) || 60000;
const STATUS_TOOL = "supersuit_status";
const OLD_STATUS_TOOL = "opencase_status";   // what the commands called it before the rename

function settings() {
  let file = {};
  for (const dir of [".supersuit", ".opencase"]) {
    try { file = JSON.parse(fs.readFileSync(path.join(os.homedir(), dir, "claude-code.json"), "utf8")); break; } catch {}
  }
  return {
    url: String(env("URL") || file.url || "http://localhost:13641").replace(/\/+$/, ""),
    token: String(env("TOKEN") || file.token || "")
  };
}

const HOW = "Open SuperSuit in your browser, open Settings → Claude Code in the top bar, press \"Make a link token\" and tick \"Connect Claude Code\".";

async function httpApi(method, route, body, app) {
  const { url, token } = settings();
  if (!token) return { error: `No SuperSuit link token yet. ${HOW}` };
  let res;
  try {
    res = await fetch(`${url}${route}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, "X-SuperSuit-Internal": "1", ...(body ? { "Content-Type": "application/json" } : {}), ...(app ? { "X-SuperSuit-App": String(app).replace(/[^\w .()/-]/g, "").slice(0, 40) } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
  } catch (err) {
    return { error: `Can't reach SuperSuit at ${url} (${err.cause && err.cause.code || err.message}). Is it running? Set SUPERSUIT_URL if it's somewhere else.` };
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return { error: data.error || `SuperSuit answered ${res.status}.` };
  return data;
}

// The running copy of SuperSuit itself (#1484): which code it runs, and loading new code without a new sign-in
const PROBLEMS_TOOL = "supersuit_problems";
const problemsTool = {
  name: PROBLEMS_TOOL,
  description: "What went wrong in SuperSuit itself lately: errors on the person's open page and on the server, newest first, with where in the code. Read it after update_supersuit, or after changing SuperSuit's code, to see that the new version runs clean. It holds nothing from the case.",
  inputSchema: { type: "object", properties: {} },
  annotations: { readOnlyHint: true }
};
const VERSION_TOOL = "supersuit_version";
const UPDATE_TOOL = "update_supersuit";
const versionTools = [
  {
    name: VERSION_TOOL,
    description: "Which version and commit of SuperSuit is running, and whether the code on its computer is newer than what the server or the open page has loaded. check: true also asks the repository for newer commits (needs the network).",
    inputSchema: { type: "object", properties: { check: { type: "boolean", description: "Also look for newer commits in the repository" } } },
    annotations: { readOnlyHint: true }
  },
  {
    name: UPDATE_TOOL,
    description: "Loads new SuperSuit code into the running copy without the person signing in again: after you changed SuperSuit's own files on this computer, or to download newer commits. It restarts the server when server code changed and reloads the open page; the case is saved first. pull: true downloads newer commits first (fast-forward only). Does not change the case. Afterwards wait a few seconds and call supersuit_status.",
    inputSchema: { type: "object", properties: {
      pull: { type: "boolean", description: "Download newer commits first (git pull --ff-only)" },
      back: { type: "boolean", description: "Go back to the version from before the last update, when the update broke something. Nothing is deleted; pull: true returns to the newest." },
      restart: { type: "boolean", description: "true: restart the server even if nothing looks changed. false: never restart. Left out: restart only when server code changed." }
    } }
  }
];

const statusTool = {
  name: STATUS_TOOL,
  description: "Is SuperSuit connected, which case is open, and can Claude Code change it or only read it? Call this first, and whenever a SuperSuit tool says it isn't connected.",
  inputSchema: { type: "object", properties: {} }
};

// --- A short tool list for hosts that load every tool into the conversation (#1326) ----------------------------
// With changes allowed SuperSuit offers several hundred tools; their descriptions alone are longer than many models'
// whole context. Claude Code loads tools as it needs them, so it gets them all. Other hosts get SuperSuit's core
// tools plus find_tools and call_tool, which reach the rest. SUPERSUIT_TOOLS=all or =short overrides the choice.
const FIND_TOOL = "find_tools";
const CALL_TOOL = "call_tool";
const SHORT_OVER = 80;

/**
 * One MCP server. The script itself (stdio) makes one that reaches SuperSuit over HTTP with the link token; the
 * SuperSuit server makes one per request for apps that connect by address (/mcp, #1442), with an api() that asks
 * its own bridge. Same tools, same rules, one definition.
 *   api(method, route, body) → the JSON of /api/bridge/status | tools | call, or { error }
 *   client: the app's name from an earlier initialize, when this one won't see it
 */
function create(opts = {}) {
let client = String(opts.client || "");
// The app's own name goes with each request, so SuperSuit can show which app made a call (#1445)
const api = opts.api || ((method, route, body) => httpApi(method, route, body, client));
const canReadFiles = opts.files !== false;
// The version tools (#1484): offered unless the caller says no (the server's /mcp, for an app that isn't on this computer)
const offered = [...(opts.version !== false ? [versionTools[0]] : []), ...(opts.problems !== false ? [problemsTool] : []), ...(opts.version !== false && opts.update !== false ? [versionTools[1]] : [])];   // false when the app isn't on this computer (the server says, for /mcp)


function wantShort(count) {
  const mode = String(env("TOOLS")).toLowerCase();
  if (mode === "all") return false;
  if (mode === "short") return true;
  return count > SHORT_OVER && !/claude[\s-]?code/i.test(client);
}

const asMcpTool = t => ({
  name: t.name,
  description: `${t.edits ? "[Changes the case] " : ""}${t.description}`.slice(0, 2000),
  inputSchema: t.inputSchema && t.inputSchema.type === "object" ? t.inputSchema : { type: "object", properties: {} },
  annotations: { readOnlyHint: !t.edits }
});

const words = text => String(text || "").toLowerCase().replace(/_/g, " ").match(/[a-z0-9]{2,}/g) || [];
const STOP = new Set(["the", "and", "for", "with", "that", "this", "from", "what", "how", "can", "you", "are", "all", "any", "one", "use", "tool", "tools", "case", "to", "of", "in", "on", "is", "it", "my", "me", "do", "an", "or", "be"]);

/** The tools that best fit some words: a word in the name counts most, a rare word more than a common one */
function findTools(tools, query, limit = 8) {
  const q = [...new Set(words(query).filter(w => !STOP.has(w)))];
  if (!q.length) return [];
  const docs = tools.map(t => ({ t, name: new Set(words(t.name)), body: new Set(words(t.description)) }));
  const stem = w => (w.length > 4 ? w.replace(/(ing|ions?|es|s)$/, "") : w);
  const has = (set, w) => set.has(w) || [...set].some(x => stem(x) === stem(w));
  const rare = w => Math.log(1 + docs.length / (1 + docs.filter(d => has(d.name, w) || has(d.body, w)).length));
  const exact = query.trim().toLowerCase().replace(/\s+/g, "_");
  return docs.map(d => ({ t: d.t, score: (d.t.name === exact ? 100 : 0) + q.reduce((n, w) => n + (has(d.name, w) ? 3 : has(d.body, w) ? 1 : 0) * rare(w), 0) }))
    .filter(x => x.score > 0).sort((a, b) => b.score - a.score || a.t.name.localeCompare(b.t.name)).slice(0, Math.max(1, Math.min(20, Number(limit) || 8))).map(x => x.t);
}

function shortList(tools) {
  const canEdit = tools.some(t => t.edits);
  return [
    ...tools.filter(t => t.core).map(asMcpTool),
    {
      name: FIND_TOOL,
      description: `SuperSuit has ${tools.length} tools; only the main ones are listed. Describe what you want to do (for example "draft a motion to compel", "deadlines", "add a fact to the chronology") and this returns the tools that fit, each with its arguments. Then run one with ${CALL_TOOL}.`,
      inputSchema: { type: "object", properties: { query: { type: "string", description: "What you want to do, in a few words." }, limit: { type: "integer", description: "How many to return (default 8, at most 20)." } }, required: ["query"] },
      annotations: { readOnlyHint: true }
    },
    {
      name: CALL_TOOL,
      description: `Runs a SuperSuit tool by name, with the arguments ${FIND_TOOL} showed for it.${canEdit ? " Some tools change the case; each change is saved in SuperSuit's History." : " SuperSuit lets you read the case only, so tools that change it aren't offered."}`,
      inputSchema: { type: "object", properties: { name: { type: "string", description: `The tool's name, from ${FIND_TOOL}.` }, arguments: { type: "object", description: "The tool's arguments." } }, required: ["name"] },
      annotations: { readOnlyHint: !canEdit }
    }
  ];
}

let lastNames = "";
let lastTools = [];
let takesFiles = false;
let givesFiles = false;
async function allTools() {
  const data = await api("GET", "/api/bridge/tools");
  const every = Array.isArray(data.tools) ? data.tools : [];
  // Tools marked internal are for this script, not the assistant: receive_file is how add_file hands a file over
  takesFiles = canReadFiles && every.some(t => t.internal && t.name === RECEIVE_TOOL);
  givesFiles = canReadFiles && every.some(t => t.internal && t.name === SEND_TOOL);
  lastTools = [...every.filter(t => !t.internal), ...(takesFiles ? [ADD_FILE] : []), ...(givesFiles ? [SAVE_FILE] : [])];
  lastNames = lastTools.map(t => t.name).join(",");
  return lastTools;
}

async function listTools() {
  const tools = await allTools();
  return [statusTool, ...offered, ...(wantShort(tools.length) ? shortList(tools) : tools.map(asMcpTool))];
}

/** The problems log as lines, newest first (the wording of modules/problems.js, which this script can't load) */
function problemLines(list) {
  if (!list.length) return "No problems recorded.";
  const now = Date.now();
  const ago = at => { const m = Math.max(0, Math.round((now - at) / 60000)); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
  const page = list.filter(e => e.where === "page").length;
  return `${list.length} problem${list.length === 1 ? "" : "s"} recorded (${page} on the page, ${list.length - page} on the server), newest first:\n` +
    list.map(e => `[${e.where}] ${e.message}${e.source ? ` (${e.source})` : ""}${e.window ? ` in "${e.window}"` : ""}${e.times > 1 ? ` ×${e.times}` : ""}, ${ago(e.at)}${e.commit ? `, on ${e.commit}` : ""}`).join("\n");
}

function asText(value) {
  let text = typeof value === "string" ? value : JSON.stringify(value, null, 1);
  if (text === undefined) text = "OK";
  if (text.length > MAX_TEXT) text = `${text.slice(0, MAX_TEXT)}\n… (cut at ${MAX_TEXT} characters; ask for less, e.g. fewer pages)`;
  return text;
}

async function callTool(name, args) {
  if (name === STATUS_TOOL || name === OLD_STATUS_TOOL) {
    const s = await api("GET", "/api/bridge/status");
    if (s.error) return { content: [{ type: "text", text: s.error }], isError: true };
    const text = s.connected
      ? `Connected to SuperSuit. Open case: ${s.caseTitle || "(untitled)"}. ${s.tools} tools. Claude Code can ${s.allowEdits ? "read and change the case (each change is saved in SuperSuit's History, so the person can undo it)" : "only read the case (the person can allow changes in SuperSuit)"}.`
      : `SuperSuit is running but no tab is connected. ${HOW}`;
    return { content: [{ type: "text", text }] };
  }
  if ((name === VERSION_TOOL || name === UPDATE_TOOL) && !offered.some(t => t.name === name)) return { content: [{ type: "text", text: "Only an app on the computer SuperSuit runs on may do that." }], isError: true };
  if (name === PROBLEMS_TOOL) {
    const out = await api("GET", "/api/bridge/problems");
    if (out.error) return { content: [{ type: "text", text: out.error }], isError: true };
    return { content: [{ type: "text", text: problemLines(out.problems || []) }] };
  }
  if (name === VERSION_TOOL) {
    const v = await api("GET", `/api/bridge/version${args && args.check ? "?check=1" : ""}`);
    if (v.error && !v.version) return { content: [{ type: "text", text: v.error }], isError: true };
    const lines = [`SuperSuit ${v.version ? `v${v.version}` : ""}${v.commit ? `, commit ${v.commit}` : ""}${v.branch ? ` on ${v.branch}` : ""}.`,
      v.serverStale ? "The server is running older code than is on its computer: update_supersuit loads it." : "The server is running the code on its computer.",
      v.behind > 0 ? `The repository has ${v.behind} newer commit${v.behind === 1 ? "" : "s"}: update_supersuit with pull: true downloads them.${(v.incoming || []).length ? ` Newest: ${v.incoming.slice(0, 5).join("; ")}` : ""}` : v.checkedAt ? "No newer commits in the repository." : "",
      v.heldBack ? "This is the version from before the last update (someone went back): update_supersuit with pull: true returns to the newest." : v.canGoBack ? `update_supersuit with back: true returns to the version before the last update (${v.before.commit}).` : "",
      v.supervised ? "It can restart by itself." : v.desktop ? "This is the desktop app, which updates from its File menu." : 'It was not started with "npm run start", so a restart has to be done by hand.',
      v.error || ""];
    return { content: [{ type: "text", text: lines.filter(Boolean).join(" ") }] };
  }
  if (name === UPDATE_TOOL) {
    const out = await api("POST", "/api/bridge/update", { pull: !!(args && args.pull), ...(args && args.back ? { back: true } : {}), ...(args && typeof args.restart === "boolean" ? { restart: args.restart } : {}) });
    if (out.error) return { content: [{ type: "text", text: out.error }], isError: true };
    return { content: [{ type: "text", text: out.summary || "Done." }] };
  }
  if (name === FIND_TOOL && !lastTools.some(t => t.name === FIND_TOOL)) {
    const tools = lastTools.length ? lastTools : await allTools();
    const found = findTools(tools, args && args.query, args && args.limit);
    if (!found.length) return { content: [{ type: "text", text: tools.length ? `No SuperSuit tool fits "${String(args && args.query || "").slice(0, 80)}". Try other words, such as the name of the document or step.` : `SuperSuit isn't connected. ${HOW}` }], isError: true };
    return { content: [{ type: "text", text: asText(found.map(t => ({ name: t.name, changes_the_case: !!t.edits, description: t.description, arguments: t.inputSchema && t.inputSchema.properties || {}, ...(t.inputSchema && t.inputSchema.required ? { required: t.inputSchema.required } : {}) }))) }] };
  }
  if (name === CALL_TOOL && !lastTools.some(t => t.name === CALL_TOOL)) {
    const inner = args && typeof args.name === "string" ? args.name.trim() : "";
    if (!inner || inner === CALL_TOOL) return { content: [{ type: "text", text: `Give the tool's name (from ${FIND_TOOL}) in "name" and its arguments in "arguments".` }], isError: true };
    let innerArgs = args.arguments;
    if (typeof innerArgs === "string") { try { innerArgs = JSON.parse(innerArgs); } catch { return { content: [{ type: "text", text: "\"arguments\" wasn't valid JSON. Send it as an object." }], isError: true }; } }
    return callTool(inner, innerArgs && typeof innerArgs === "object" ? innerArgs : {});
  }
  if (name === ADD_FILE.name) return addFiles(args || {});
  if (name === SAVE_FILE.name) return saveFile(args || {});
  if (name === SEND_TOOL) return { content: [{ type: "text", text: `Use ${SAVE_FILE.name} with a folder.` }], isError: true };
  if (name === RECEIVE_TOOL) return { content: [{ type: "text", text: `Use ${ADD_FILE.name} with the file's path.` }], isError: true };
  const data = await api("POST", "/api/bridge/call", { name, arguments: args || {} });
  const result = data.error ? { error: data.error } : data.result;
  const failed = !!(result && typeof result === "object" && result.error);
  return { content: [{ type: "text", text: asText(result) }], ...(failed ? { isError: true } : {}) };
}

// --- Add a file from this computer (#1444) ----------------------------------------------------------------------

async function addFiles(args) {
  if (!lastTools.length) await allTools();
  if (!takesFiles) return { content: [{ type: "text", text: canReadFiles ? "SuperSuit doesn't let this app add files. In SuperSuit, open Settings → Claude Code and turn on \"Let Claude Code change the case\" and \"Let it add and save files on this computer\"." : "Files can be added only by an app on the same computer as SuperSuit." }], isError: true };
  const asked = [...(Array.isArray(args.paths) ? args.paths : []), ...(typeof args.path === "string" ? [args.path] : [])].map(String).filter(Boolean);
  if (!asked.length) return { content: [{ type: "text", text: "Give the file's path in \"path\" (or several in \"paths\"). A folder's path adds the documents in it." }], isError: true };
  const { files, skipped } = pickFiles(asked);
  const out = [];
  for (const f of files) {
    let data;
    try { data = fs.readFileSync(f.path).toString("base64"); } catch (err) { out.push({ file: f.path, added: false, error: `Couldn't read it (${err.code || err.message}).` }); continue; }
    const r = await bridgeCall(RECEIVE_TOOL, { name: path.basename(f.path), type: FILE_TYPES[f.ext] || "", data, as: FILE_AS.includes(args.as) ? args.as : "evidence" });
    out.push({ file: f.path, ...(r.error ? { added: false, error: r.error } : r.result) });
  }
  for (const s of skipped) out.push({ file: s.path, added: false, error: s.why });
  const failed = !out.some(o => o.added || o.already);
  return { content: [{ type: "text", text: asText({ files: out }) }], ...(failed ? { isError: true } : {}) };
}

// --- Save a file from the case to this computer (#1444) -----------------------------------------------------------

async function saveFile(args) {
  const no = text => ({ content: [{ type: "text", text }], isError: true });
  if (!lastTools.length) await allTools();
  if (!givesFiles) return no(canReadFiles ? "SuperSuit doesn't let this app save files. In SuperSuit, open Settings → Claude Code and turn on \"Let Claude Code change the case\" and \"Let it add and save files on this computer\"." : "Saving files works only for an app on the computer SuperSuit runs on.");
  if (!SAVE_WHAT.includes(args.what)) return no(`"what" must be one of: ${SAVE_WHAT.join(", ")}.`);
  if (typeof args.folder !== "string" || !args.folder.trim()) return no("Give the folder to save into in \"folder\", e.g. ~/Documents.");
  const folder = expand(args.folder.trim());
  if (hidden(folder)) return no("Files aren't saved into hidden folders (names that start with a dot).");
  let st = null;
  try { st = fs.statSync(folder); } catch {}
  if (!st || !st.isDirectory()) return no(`There is no folder at ${folder}. Make it first, or name another.`);
  const r = await bridgeCall(SEND_TOOL, { what: args.what, draft: args.draft, format: args.format });
  if (r.error) return no(r.error);
  const got = r.result || {};
  if (got.error || typeof got.text !== "string" || !got.name) return { content: [{ type: "text", text: asText(got.error ? got : { error: "SuperSuit sent nothing to save." }) }], isError: true };
  const to = freePath(folder, got.name);
  try { fs.writeFileSync(to, got.text, { flag: "wx" }); } catch (err) { return no(`Couldn't write ${to} (${err.code || err.message}).`); }
  return { content: [{ type: "text", text: asText({ saved: to, bytes: Buffer.byteLength(got.text), note: "Nothing in the case changed." }) }] };
}

// --- Documents as resources (#618): @-mention a document or one page of it -------------------------------------

async function bridgeCall(name, args) {
  const data = await api("POST", "/api/bridge/call", { name, arguments: args || {} });
  if (data.error) return { error: data.error };
  const r = data.result;
  return r && typeof r === "object" && r.error ? { error: r.error } : { result: r };
}

async function listResources() {
  const { result } = await bridgeCall("list_documents", {});
  const docs = result && Array.isArray(result.documents) ? result.documents : [];
  return docs.map(d => ({
    uri: docUri(d.ref),
    name: d.ref,
    title: d.title ? `${d.ref}: ${d.title}` : d.ref,
    description: [d.from, `${d.pages} page${d.pages === 1 ? "" : "s"}`, d.file, d.description].filter(Boolean).join(" · ").slice(0, 400),
    mimeType: "text/plain"
  }));
}

async function readResource(uri) {
  const want = parseDocUri(uri);
  if (!want) throw new Error(`Not a SuperSuit document: ${uri}`);
  let pages = want.page ? [want.page] : null;
  if (!pages) {
    const { result, error } = await bridgeCall("list_documents", {});
    if (error) throw new Error(error);
    const doc = (result && result.documents || []).find(d => d.ref.toLowerCase() === want.ref.toLowerCase());
    if (!doc) throw new Error(`The case has no document called ${want.ref}.`);
    pages = Array.from({ length: Math.min(doc.pages, MAX_DOC_PAGES) }, (_, i) => i + 1);
  }
  const { result, error } = await bridgeCall("read_pages", { document: want.ref, pages });
  if (error) throw new Error(error);
  const text = result && typeof result.text === "string" ? result.text : asText(result);
  return { contents: [{ uri, mimeType: "text/plain", text: asText(text) }] };
}

// --- Skills as prompts (#1443): SuperSuit's own skills (the chat's buttons), offered as slash commands ----------

let lastPrompts = "";
async function allPrompts() {
  const data = await api("GET", "/api/bridge/prompts");
  const list = Array.isArray(data.prompts) ? data.prompts : [];
  lastPrompts = list.map(p => p.name).join(",");
  return list;
}

async function listPrompts() {
  return (await allPrompts()).map(p => ({
    name: p.name,
    ...(p.title ? { title: p.title } : {}),
    description: p.description || p.title || p.name,
    arguments: promptArgs(p.text).map(({ name, description }) => ({ name, description, required: false }))
  }));
}

async function getPrompt(name, args) {
  const p = (await allPrompts()).find(x => x.name === name);
  if (!p) { const err = new Error(`SuperSuit has no prompt called ${String(name)}. It may belong to a pack of tools that is off for this matter, or need "Let Claude Code change the case".`); err.code = -32602; throw err; }
  return { description: p.description || p.title || p.name, messages: [{ role: "user", content: { type: "text", text: fillPrompt(p.text, args) } }] };
}

/** One JSON-RPC message in, the reply out (null for a notification) */
async function handle(msg) {
  const { id, method, params } = msg || {};
  const isRequest = id !== undefined && id !== null;
  try {
    if (method === "initialize") {
      client = String(params && params.clientInfo && params.clientInfo.name || "");
      return reply(id, {
        protocolVersion: (params && params.protocolVersion) || "2025-06-18",
        capabilities: { tools: { listChanged: true }, resources: { listChanged: true }, prompts: { listChanged: true } },
        serverInfo: { name: "supersuit", version: VERSION },
        instructions: wantShort(SHORT_OVER + 1) ? `${INSTRUCTIONS} Only the main tools are listed: use ${FIND_TOOL} to find the others (drafting, discovery, deadlines, trial) and ${CALL_TOOL} to run one.` : INSTRUCTIONS
      });
    }
    if (method === "ping") return reply(id, {});
    if (method === "tools/list") return reply(id, { tools: await listTools() });
    if (method === "tools/call") return reply(id, await callTool(params && params.name, params && params.arguments));
    if (method === "resources/list") return reply(id, { resources: await listResources() });
    if (method === "resources/templates/list") return reply(id, { resourceTemplates: RESOURCE_TEMPLATES });
    if (method === "resources/read") return reply(id, await readResource(params && params.uri));
    if (method === "prompts/list") return reply(id, { prompts: await listPrompts() });
    if (method === "prompts/get") return reply(id, await getPrompt(params && params.name, params && params.arguments));
    if (isRequest) return fail(id, -32601, `Method not found: ${method}`);
  } catch (err) {
    if (isRequest) return fail(id, (err && err.code) || -32603, err && err.message ? err.message : String(err));
  }
  return null;
}

// The tab can turn edits on or off, or connect after Claude Code started: tell Claude Code the list changed
let watching = null;
function watch(send) {
  if (watching) return;
  watching = setInterval(async () => {
    const data = await api("GET", "/api/bridge/tools").catch(() => ({}));
    const names = (Array.isArray(data.tools) ? data.tools : []).map(t => t.name).join(",");
    if (names !== lastNames) {
      lastNames = names;
      send({ jsonrpc: "2.0", method: "notifications/tools/list_changed" });
      send({ jsonrpc: "2.0", method: "notifications/resources/list_changed" });
    }
    const before = lastPrompts;
    await allPrompts().catch(() => {});
    if (lastPrompts !== before) send({ jsonrpc: "2.0", method: "notifications/prompts/list_changed" });
  }, 15000);
  watching.unref();
}

return { handle, watch, listTools, callTool, listResources, readResource, listPrompts, getPrompt, findTools, shortList, wantShort, asText, clientName: () => client };
}

// --- Files (#1444) ----------------------------------------------------------------------------------------------
const RECEIVE_TOOL = "receive_file";
const FILE_AS = ["evidence", "discovery", "answer"];
const MAX_FILE_BYTES = 14 * 1024 * 1024;   // base64 of this fits the server's 20 MB body
const MAX_FILES = 20;
// What SuperSuit's upload reads. Anything else is refused here, so a path that isn't a document is never opened.
const FILE_TYPES = {
  pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", txt: "text/plain", md: "text/markdown", csv: "text/csv",
  eml: "message/rfc822", msg: "application/vnd.ms-outlook", html: "text/html", htm: "text/html",
  mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", ogg: "audio/ogg", mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm"
};
const ADD_FILE = {
  name: "add_file",
  description: "Adds a file from this computer to the case as a document: a PDF, a photo or scan, a Word or text file, an email (.eml, .msg), a recording. It goes through SuperSuit's own upload, so its pages are read and it gets a label (Exhibit 4) you can cite. Give a file's path, several, or a folder (the documents directly in it, up to 20). Only for files the person names or asks for. A file already in the case isn't added twice.",
  inputSchema: { type: "object", properties: {
    path: { type: "string", description: "The file's or folder's path on this computer, e.g. ~/Documents/lease.pdf" },
    paths: { type: "array", items: { type: "string" }, description: "Several paths." },
    as: { type: "string", enum: FILE_AS, description: "evidence (default): an exhibit. discovery: a discovery document from the other side or to them. answer: pages of the answer." }
  } },
  edits: true,
  core: true
};
/** A path in the folder that isn't taken: "name.ext", then "name (2).ext". The name is SuperSuit's, cleaned. */
function freePath(folder, name) {
  const clean = path.basename(String(name)).replace(/[<>:"/\\|?*\x00-\x1f]+/g, " ").replace(/^\.+/, "").trim() || "supersuit-file.txt";
  const ext = path.extname(clean);
  const stem = clean.slice(0, clean.length - ext.length);
  for (let n = 1; n < 1000; n++) {
    const to = path.join(folder, n === 1 ? clean : `${stem} (${n})${ext}`);
    if (!fs.existsSync(to)) return to;
  }
  return path.join(folder, `${stem} ${Date.now()}${ext}`);
}

const SEND_TOOL = "send_file";
const SAVE_WHAT = ["draft", "calendar", "chronology"];
const SAVE_FILE = {
  name: "save_file",
  description: "Saves something from the case as a file in a folder on this computer: a draft (a web page Word opens, or plain text), the calendar of deadlines (.ics, for a calendar app) or the chronology (.csv, for a spreadsheet). It never replaces a file: a taken name gets (2). Nothing in the case changes.",
  inputSchema: { type: "object", properties: {
    what: { type: "string", enum: SAVE_WHAT },
    draft: { type: "string", description: "For a draft: words from its title." },
    format: { type: "string", enum: ["html", "txt"], description: "For a draft: html (default, keeps the formatting; Word opens it) or txt." },
    folder: { type: "string", description: "The folder to save into, e.g. ~/Documents. It must exist." }
  }, required: ["what", "folder"] },
  edits: false,
  core: true
};
const hidden = p => p.split(/[\\/]/).some(part => part.startsWith(".") && part !== "." && part !== "..");
const expand = p => path.resolve(p.startsWith("~") ? path.join(os.homedir(), p.slice(1)) : p);

/** Paths asked for → the files to send and the ones left out, each with why. Reads names and sizes only. */
function pickFiles(asked) {
  const files = [];
  const skipped = [];
  const take = (full, quiet) => {
    const ext = path.extname(full).slice(1).toLowerCase();
    let st;
    try { st = fs.statSync(full); } catch { if (!quiet) skipped.push({ path: full, why: "There is no file at that path." }); return; }
    if (!st.isFile()) return;
    if (hidden(full)) { if (!quiet) skipped.push({ path: full, why: "Hidden files and folders (names that start with a dot) aren't added." }); return; }
    if (!FILE_TYPES[ext]) { if (!quiet) skipped.push({ path: full, why: `SuperSuit's upload doesn't read .${ext || "(no extension)"} files.` }); return; }
    if (st.size > MAX_FILE_BYTES) { skipped.push({ path: full, why: `Larger than ${MAX_FILE_BYTES / 1024 / 1024} MB: drop it on the SuperSuit page instead.` }); return; }
    if (!st.size) { skipped.push({ path: full, why: "The file is empty." }); return; }
    if (files.length >= MAX_FILES) { skipped.push({ path: full, why: `Only ${MAX_FILES} files at a time: ask again for this one.` }); return; }
    if (!files.some(f => f.path === full)) files.push({ path: full, ext });
  };
  for (const raw of asked) {
    const full = expand(raw);
    let st = null;
    try { st = fs.statSync(full); } catch {}
    if (st && st.isDirectory()) {
      if (hidden(full)) { skipped.push({ path: full, why: "Hidden files and folders (names that start with a dot) aren't added." }); continue; }
      let names = [];
      try { names = fs.readdirSync(full).sort(); } catch { skipped.push({ path: full, why: "Couldn't open that folder." }); continue; }
      const before = files.length + skipped.length;
      for (const n of names) take(path.join(full, n), true);
      if (files.length + skipped.length === before) skipped.push({ path: full, why: "No documents SuperSuit reads are directly in that folder." });
    } else take(full, false);
  }
  return { files, skipped };
}

// A skill's words can have blanks, written [the draft's name]: each is an argument the person may fill in
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "value";
function promptArgs(text) {
  const out = [];
  for (const m of String(text || "").matchAll(/(?<!#)\[([^\[\]\n]{2,80})\]/g)) {
    const name = slug(m[1]);
    if (!out.some(a => a.name === name)) out.push({ name, description: m[1], blank: m[0] });
  }
  return out;
}
/** The skill's words with the blanks filled in; a blank left empty stays as written, for the assistant to ask about */
function fillPrompt(text, args) {
  let out = String(text || "");
  for (const a of promptArgs(text)) {
    const v = args && args[a.name] != null ? String(args[a.name]).trim() : "";
    if (v) out = out.split(a.blank).join(v);
  }
  return out;
}

const DOC_URI = "supersuit://document/";
const MAX_DOC_PAGES = 40;
const docUri = (ref, page) => `${DOC_URI}${encodeURIComponent(ref)}${page ? `/page/${page}` : ""}`;

/** supersuit://document/Exhibit%203[/page/2] → { ref, page } (null when it isn't one of ours); the earlier opencase:// is read too */
function parseDocUri(uri) {
  const m = String(uri || "").match(/^(?:supersuit|opencase):\/\/document\/([^/]+)(?:\/page\/(\d+))?\/?$/);
  if (!m) return null;
  let ref;
  try { ref = decodeURIComponent(m[1]); } catch { return null; }
  return { ref, page: m[2] ? Number(m[2]) : null };
}

const RESOURCE_TEMPLATES = [{
  uriTemplate: `${DOC_URI}{document}/page/{page}`,
  name: "document-page",
  title: "One page of a case document",
  description: "One page of a document in the case open in SuperSuit, e.g. supersuit://document/Exhibit%203/page/2. {document} is the ref from the resource list (\"Answer\", \"Discovery 2\", \"Exhibit 3\").",
  mimeType: "text/plain"
}];

// --- JSON-RPC over stdio (one JSON message per line) --------------------------------------------------------------

const reply = (id, result) => ({ jsonrpc: "2.0", id, result });
const fail = (id, code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });

const INSTRUCTIONS = "These tools work on the matter open in SuperSuit, a private records and case workspace, through the person's browser tab. Start with supersuit_status, then get_case_overview or list_documents. Cite the matter's own documents for facts (Exhibit 3, Pg 2). When the person tells you something that happened, in their own words, keep those words with add_note before you build on them. The person can watch you work: say what you are about to check and what you found with working_note, a sentence at a time, before a run of calls and at each conclusion. Tools marked [Changes the case] edit it; each change goes into SuperSuit's History. Describe what the documents and rules say; don't present it as legal advice.";

const main = create();
const { handle, listTools, callTool, listResources, readResource, findTools, shortList, wantShort, asText } = main;

if (require.main === module) {
  const send = msg => process.stdout.write(`${JSON.stringify(msg)}\n`);
  let buf = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", chunk => {
    buf += chunk;
    let at;
    while ((at = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, at).trim();
      buf = buf.slice(at + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { send(fail(null, -32700, "Parse error")); continue; }
      if (msg.method === "notifications/initialized") main.watch(send);
      handle(msg).then(out => { if (out) send(out); });
    }
  });
  process.stdin.on("end", () => process.exit(0));
}

module.exports = { freePath, pickFiles, FILE_TYPES, promptArgs, fillPrompt, create, handle, listTools, callTool, findTools, shortList, wantShort, settings, asText, parseDocUri, docUri, listResources, readResource };
