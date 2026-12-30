// Function Module: the Claude Code link (#612). With it on, Claude Code (through the SuperSuit plugin's MCP script)
// can use the same tools as SuperSuit's own chat agent on the case open here. This tab waits for calls (a long poll
// to the SuperSuit server), runs each with the tool's own function, and sends the result back. Changing the case
// needs "Let Claude Code change the case"; each change is its own History entry, so Undo takes it back.

var claudeCodeLink = {
  on: false, allowEdits: false, allowFiles: false, connected: false, error: "", calls: [], token: null, savedTo: null, url: "", loop: 0
};
window.claudeCodeLink = claudeCodeLink;   // read by open-agent-view.js (a call's details, the agent view window)
const CLAUDE_LINK_KEY = "opencase:claudeCodeLink";
const CLAUDE_MAX_RESULT = 60000;   // characters of one result sent to Claude Code
const CLAUDE_SKIP = new Set(["run_subagents", "find_tools"]);
// Add a file from the assistant's side (#1444). The plugin's script reads the file on this computer and hands it
// over with this tool, which only the script calls (it is "internal": never listed to the assistant). The tab
// offers it only with both "change the case" and "add files" on.
const CLAUDE_NO_MODEL = /no ai model|needs an ai model|connect (one|a model) in ai settings/i;
const CLAUDE_FILE_TOOL = "receive_file";
const CLAUDE_SEND_TOOL = "send_file";
// A note from the assistant on what it is doing and why, for the person watching (the Activity panel, the agent view
// window). Only the link offers it: SuperSuit's own chat shows its steps already. It changes nothing.
const CLAUDE_NOTE_TOOL = "working_note";
const CLAUDE_FILE_MODES = { evidence: "exhibits", discovery: "discovery", answer: "answer" };

/** The tools Claude Code is offered: the chat agent's read tools, plus the actions when edits are allowed. As in
 *  the chat, a pack that is off for this matter keeps its tools out of the list (a household's records aren't
 *  offered 280 lawsuit tools). A call to one is told which pack to turn on, and manage_packs turns it on. */
window.claudeCodeTools = function claudeCodeTools(allowEdits = claudeCodeLink.allowEdits) {
  const registered = AgentTools.schemas("agent");
  const read = Packs.filterTools(caseData, [...(window.CHAT_TOOLS || []), ...registered.read]);
  const actions = allowEdits ? Packs.filterTools(caseData, [...ChatAgent.ACTION_TOOLS, ...registered.actions]) : [];
  const seen = new Set();
  const out = [];
  for (const [list, edits] of [[read, false], [actions, true]]) {
    for (const t of list) {
      const f = t.function || t;
      // a connector's tools (#1450) stay with SuperSuit's own assistant: an outside app isn't given a way through to them
      if (!f || !f.name || seen.has(f.name) || CLAUDE_SKIP.has(f.name) || (window.connectorToolNames && connectorToolNames.has(f.name))) continue;
      seen.add(f.name);
      out.push({ name: f.name, description: f.description || "", inputSchema: f.parameters || { type: "object", properties: {} }, edits, core: ToolRouter.CORE.includes(f.name) });
    }
  }
  if (!seen.has(CLAUDE_NOTE_TOOL)) {
    out.push({ name: CLAUDE_NOTE_TOOL, edits: false, core: true,
      description: "Tell the person watching SuperSuit what you are doing and why, in a sentence or two: what you are about to check, what you found, why you are changing something. It shows in their Activity panel and agent view as you work and changes nothing in the matter. Use it before a run of calls and when you reach a conclusion, so they can follow your reasoning.",
      inputSchema: { type: "object", properties: { note: { type: "string", description: "What you are doing or found, in plain words" }, about: { type: "string", description: "Optional: the page or item it is about, as cited (\"Discovery 3, Pg 4\")" } }, required: ["note"] } });
  }
  if (allowEdits && claudeCodeLink.allowFiles && !seen.has(CLAUDE_FILE_TOOL)) {
    out.push({ name: CLAUDE_FILE_TOOL, description: "A file read by the SuperSuit plugin on this computer, handed to the case's upload.", edits: true, internal: true,
      inputSchema: { type: "object", properties: { name: { type: "string" }, type: { type: "string" }, data: { type: "string" }, as: { type: "string" } }, required: ["name", "data"] } });
  }
  // The other way (#1444): a draft, the calendar or the chronology as a file the script writes to a folder. It
  // changes nothing in the case, but puts a file on the computer, so it is behind the same switch.
  if (allowEdits && claudeCodeLink.allowFiles && !seen.has(CLAUDE_SEND_TOOL)) {
    out.push({ name: CLAUDE_SEND_TOOL, description: "A draft, the calendar or the chronology as a file, for the SuperSuit plugin to save on this computer.", edits: false, internal: true,
      inputSchema: { type: "object", properties: { what: { type: "string" }, draft: { type: "string" }, format: { type: "string" } }, required: ["what"] } });
  }
  return out;
};

/** The prompts Claude Code is offered (#1443): the chat's skills whose tools are all offered now, so a pack that is
 *  off, or a skill that changes the case while the link is read-only, isn't listed */
window.claudeCodePrompts = function claudeCodePrompts(tools = claudeCodeTools()) {
  const have = new Set(tools.map(t => t.name));
  return AgentSkills.list().filter(s => s.prompt && (s.tools || []).length && s.tools.every(t => have.has(t)))
    .map(s => ({ name: s.id, title: s.label, description: s.description || "", text: s.prompt, tools: s.tools }));
};

/** Nothing a person entered: "", 0, false, and lists or objects of only those */
function claudeEmpty(v) {
  if (v == null || v === "" || v === 0 || v === false) return true;
  if (Array.isArray(v)) return v.every(claudeEmpty);
  if (typeof v === "object") return Object.values(v).every(claudeEmpty);
  return false;
}
let claudeRunning = 0;

/** A file from the plugin's script goes through the same function as a file dropped on the page */
async function claudeReceiveFile(args) {
  if (!claudeCodeLink.allowFiles) return { error: "SuperSuit doesn't let Claude Code add files. Ask the person to turn on \"Let it add and save files on this computer\" in SuperSuit (Settings → Claude Code)." };
  const name = String(args.name || "").split(/[\\/]/).pop().trim();
  if (!name || typeof args.data !== "string" || !args.data) return { error: "No file came through." };
  const mode = CLAUDE_FILE_MODES[args.as] || "exhibits";
  let bytes;
  try { bytes = Uint8Array.from(atob(args.data), ch => ch.charCodeAt(0)); } catch { return { error: `${name} didn't come through whole.` }; }
  const file = new File([bytes], name, { type: String(args.type || "") });
  // The same file again: say where it is, and don't stop to ask the person
  if (mode !== "answer") {
    let same = null;
    try { same = DuplicateFiles.findByHash(caseData, await sha256Hex(file)); } catch {}
    if (same) return { added: false, already: same.label, step: `${name} is already in the case as ${same.label}` };
  }
  const list = () => (DocBrowser.runTool(caseData, "list_documents", {}) || {}).documents || [];
  const before = new Map(list().map(d => [d.ref, d.pages]));
  await handleFiles([file], mode);
  const added = list().filter(d => before.get(d.ref) !== d.pages).map(d => ({ ref: d.ref, pages: d.pages, ...(d.file ? { file: d.file } : {}) }));
  if (!added.length) return { added: false, error: `SuperSuit couldn't read ${name} as a document.` };
  return { added: true, documents: added, step: `Added ${name} as ${added.map(d => d.ref).join(", ")}` };
}

const claudeCsv = rows => rows.map(r => r.map(v => { const s = String(v == null ? "" : v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(",")).join("\r\n") + "\r\n";

/** What the script saves to a folder (#1444): built by the same code as the page's own exports */
function claudeSendFile(args) {
  if (!claudeCodeLink.allowFiles) return { error: "SuperSuit doesn't let Claude Code save files. Ask the person to turn on \"Let it add and save files on this computer\" in SuperSuit (Settings → Claude Code)." };
  const what = String(args.what || "");
  if (what === "calendar") {
    const { ics, count } = CalendarExport.buildIcs(caseData, { appUrl: `${location.origin}/` });
    if (!count) return { error: "There are no dates to save yet: no deadline is open and the clerk calendar is empty." };
    return { name: `supersuit-calendar-${DiscoveryResponse.todayIso()}.ics`, text: ics, step: `Sent the calendar (${count} date${count === 1 ? "" : "s"})` };
  }
  if (what === "chronology") {
    const facts = caseData.timeline || [];
    if (!facts.length) return { error: "The chronology is empty." };
    const rows = [["No.", "Date", "Fact", "Status", "Response"], ...facts.map((f, i) => [i + 1, f.date || "", f.event || "", f.status || "", f.response || ""])];
    return { name: `supersuit-chronology-${DiscoveryResponse.todayIso()}.csv`, text: `\uFEFF${claudeCsv(rows)}`, step: `Sent the chronology (${facts.length} fact${facts.length === 1 ? "" : "s"})` };
  }
  if (what === "draft") {
    const drafts = caseData.drafts || [];
    if (!drafts.length) return { error: "There are no drafts in this case yet." };
    const want = String(args.draft || "").trim().toLowerCase();
    const words = want.split(/\s+/).filter(Boolean);
    const found = drafts.filter(d => d.id === args.draft || (words.length && words.every(w => String(d.title || "").toLowerCase().includes(w))));
    if (found.length !== 1) return { error: found.length ? "More than one draft matches: give more of its title." : "No draft has that title.", drafts: drafts.map(d => d.title) };
    const d = found[0];
    const title = String(d.title || "Draft");
    const base = title.replace(/[^\w .()-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Draft";
    if (args.format === "txt") {
      // the draft's words as its editor shows them, a blank line between paragraphs
      const el = document.createElement("div");
      el.innerHTML = String(d.html || "").replace(/<\/(p|div|h[1-6]|li|tr|blockquote)>/gi, "$&\n\n").replace(/<br\s*\/?>/gi, "\n");
      const text = (el.textContent || "").replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
      return { name: `${base}.txt`, text: `${text}\n`, step: `Sent the draft “${title}” as text` };
    }
    const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const html = `<!DOCTYPE html>\n<html><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font-family:"Times New Roman",serif;font-size:12pt;line-height:2;max-width:6.5in;margin:1in auto}</style></head><body>\n${d.html || ""}\n</body></html>\n`;
    return { name: `${base}.html`, text: html, step: `Sent the draft “${title}”` };
  }
  return { error: "what must be draft, calendar or chronology." };
}

const claudeIsEdit = name => name === CLAUDE_FILE_TOOL || ChatAgent.isActionTool(name) || !!(AgentTools.get(name) && AgentTools.get(name).edits);

/** Runs one call from Claude Code with the tool's own function. Returns the result for Claude Code. */
/** The name to show for an app: "claude-code" is Claude Code, anything else is what the app calls itself */
window.claudeAppLabel = function claudeAppLabel(app) {
  const a = String(app || "").trim();
  return !a || /^claude[\s-]?code$/i.test(a) ? "Claude Code" : a;
};

window.runClaudeCodeCall = async function runClaudeCodeCall(name, args, app = "") {
  const edits = claudeIsEdit(name);
  if (CLAUDE_SKIP.has(name)) return { error: `${name} isn't offered to Claude Code.` };
  if (edits && !claudeCodeLink.allowEdits) return { error: "SuperSuit lets Claude Code read the case only. Ask the person to turn on \"Let Claude Code change the case\" in SuperSuit (AI settings → Claude Code)." };
  const run = ChatAgent.createRun("agent", { ...agentLimits(), edits: 0 });
  let result, step;
  const who = claudeAppLabel(app);
  if (edits) holdCaseHistory(`${who}: ${name.replace(/_/g, " ")}`);
  // Many tools make an empty holder in the case the first time they look (caseData.venue = { … }). On its own that
  // isn't a change: without this, a tool that only looked, or failed, left a History entry with nothing in it.
  const had = new Set(Object.keys(caseData));
  claudeRunning++;
  try {
    if (name === CLAUDE_NOTE_TOOL) {
      const note = String((args && (args.note || args.text || args.message)) || "").trim().slice(0, 1200);
      if (!note) result = { error: "note is empty: say in a sentence what you are doing or found." };
      else { logAI(`${who}: note`, args.about ? `${note} (${String(args.about).slice(0, 120)})` : note); result = { ok: true, shown: "In the person's Activity panel and agent view." }; step = note; }
    } else if (name === CLAUDE_SEND_TOOL) {
      result = claudeSendFile(args || {});
    } else if (name === CLAUDE_FILE_TOOL) {
      result = await claudeReceiveFile(args || {});
      step = result.step;
    } else if (AgentTools.has(name)) {
      const out = await AgentTools.call(name, args || {}, { run, caseData, subagent: null, inPool: false,
        claimEdit: () => ChatAgent.claimEdit(run), fail: error => ({ result: { error } }) });
      result = out.result; step = out.step && out.step.text;
    } else if (ChatAgent.isActionTool(name)) {
      const out = await runAgentAction(name, JSON.stringify(args || {}), run);
      result = out.result; step = out.step && out.step.text;
    } else {
      result = await executeChatTool(name, args || {});
    }
    // The built-in tools: a left-out argument reads as "undefined" in their errors too
    if (!AgentTools.has(name) && result && typeof result === "object" && !Array.isArray(result)) {
      const schema = claudeCodeTools(true).find(t => t.name === name);
      if (typeof result.error === "string") result = { ...result, error: AgentTools.missingArg(result.error, schema && { parameters: schema.inputSchema }) };
      result = AgentTools.noteArgs({ ...result }, args, schema && schema.inputSchema);
    }
    // A step that wanted SuperSuit's own model, with none connected: the assistant on the other end is a model, so
    // it is told it can do the reading itself (the person may never connect one here)
    if (result && typeof result === "object" && !Array.isArray(result) && CLAUDE_NO_MODEL.test(`${result.error || ""} ${result.note || ""}`)) {
      result = { ...result, you_can: "SuperSuit has no AI model of its own connected, so it skipped the part of this step that needs one. You can do that part yourself: read the pages (list_documents, read_pages, find_in_documents), compare them, and record what you find with the tools that change the case." };
    }
  } catch (err) {
    result = { error: err && err.message ? err.message : String(err) };
  } finally {
    claudeRunning--;
    const failed = !!(result && typeof result === "object" && result.error);
    // A tool that failed leaves nothing new behind. Only when nothing else is mid-call: another call may be about
    // to fill a holder it just made
    if (!claudeRunning) for (const k of Object.keys(caseData)) if (!had.has(k) && ((failed && edits) || claudeEmpty(caseData[k]))) delete caseData[k];
    if (edits) {
      const changed = await releaseCaseHistory();
      if (changed) {
        if (typeof renderAll === "function") renderAll();
        if (step) notify(`${who}: ${step}`, "success");
      }
    }
  }
  // Claude Code reads far more than a small local model, but a whole large case in one answer still fills it up
  result = ToolRouter.fitResult(result, CLAUDE_MAX_RESULT);
  if (step && result && typeof result === "object" && !Array.isArray(result) && !result.step) result = { ...result, step };
  return result === undefined ? { ok: true } : result;
};

function claudeSaveSettings() {
  try { localStorage.setItem(CLAUDE_LINK_KEY, JSON.stringify({ on: claudeCodeLink.on, allowEdits: claudeCodeLink.allowEdits, allowFiles: claudeCodeLink.allowFiles })); } catch {}
}

/** The tools this matter's off packs put away, with the pack to turn on for each: what a call to one is told */
function claudeCodePacksOff() {
  const out = {};
  Packs.offTools(caseData).forEach(name => {
    const pack = Packs.packsOfTool(name).map(id => Packs.find(id)).find(Boolean);
    if (pack) out[name] = { id: pack.id, label: pack.label };
  });
  return out;
}

let claudeToldTools = "";
async function claudeHello() {
  const tools = claudeCodeTools();
  claudeToldTools = tools.map(t => t.name).join(",");
  const r = await fetch("/api/bridge/hello", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tools, prompts: claudeCodePrompts(tools), packsOff: claudeCodePacksOff(), caseTitle: ((document.getElementById("matterTitle") || {}).firstChild || {}).textContent || "", allowEdits: claudeCodeLink.allowEdits }) });
  if (!r.ok) throw new Error(r.status === 401 ? "Sign in to SuperSuit to use the Claude Code link." : `SuperSuit server error ${r.status}`);
}

async function claudeAnswer(call) {
  const entry = { id: call.id, name: call.name, app: call.app || "", at: new Date().toISOString(), state: "running",
    args: call.arguments || {}, headline: AgentWatch.headline(call.name, call.arguments), pages: AgentWatch.pagesOf(call.arguments) };
  if (call.app) claudeCodeLink.app = call.app;
  claudeCodeLink.calls.unshift(entry);
  claudeCodeLink.calls.length = Math.min(claudeCodeLink.calls.length, 60);
  renderClaudeCodeLink();
  // What the call changes is shown beside it and in the agent view: a light copy of the case to compare with after
  const was = claudeIsEdit(call.name) ? AgentWatch.snapshot(caseData) : null;
  const began = Date.now();
  window.claudeCallNow = entry.id;
  if (typeof agentViewSend === "function") agentViewSend(entry);
  // The History entry this call leaves, if it changes the case: Undo beside the call puts that version back (#1445)
  const newest = () => { const e = (window.caseHistory && caseHistory.entries || []).filter(x => x.kind !== "undo"); return e.length ? e[e.length - 1].at : 0; };
  const before = newest();
  const result = await runClaudeCodeCall(call.name, call.arguments, call.app);
  if (newest() > before) entry.undoAt = newest();
  entry.state = result && result.error ? "error" : "done";
  entry.note = result && result.error ? String(result.error).slice(0, 160) : (result && result.step) || "";
  entry.ms = Date.now() - began;
  entry.result = AgentWatch.asText(result);
  if (was) { entry.changes = AgentWatch.diff(was, AgentWatch.snapshot(caseData)); entry.moreChanges = entry.changes.more || 0; }
  if (window.claudeCallNow === entry.id) window.claudeCallNow = "";
  renderClaudeCodeLink();
  if (typeof agentViewSend === "function") agentViewSend(entry);
  let body;
  try { body = JSON.stringify({ id: call.id, result }); } catch { body = JSON.stringify({ id: call.id, result: { error: "The result couldn't be sent." } }); }
  await fetch("/api/bridge/result", { method: "POST", headers: { "Content-Type": "application/json" }, body }).catch(() => {});
}

/** Turns the link on or off (remembered, so it reconnects when SuperSuit opens again) */
window.setClaudeCodeLink = async function setClaudeCodeLink(on) {
  claudeCodeLink.on = !!on;
  claudeSaveSettings();
  const loop = ++claudeCodeLink.loop;
  if (!on) {
    claudeCodeLink.connected = false;
    renderClaudeCodeLink();
    await fetch("/api/bridge/bye", { method: "POST" }).catch(() => {});
    return;
  }
  let failures = 0;
  while (claudeCodeLink.on && loop === claudeCodeLink.loop) {
    try {
      if (!claudeCodeLink.connected) { await claudeHello(); claudeCodeLink.connected = true; claudeCodeLink.error = ""; renderClaudeCodeLink(); }
      const r = await fetch("/api/bridge/next");
      if (!r.ok) throw new Error(r.status === 401 ? "Sign in to SuperSuit to use the Claude Code link." : `SuperSuit server error ${r.status}`);
      const { call, known } = await r.json();
      if (loop !== claudeCodeLink.loop) break;
      if (known === false) claudeCodeLink.connected = false;   // the server restarted: say hello again
      if (call) claudeAnswer(call);
      failures = 0;
    } catch (err) {
      claudeCodeLink.connected = false;
      claudeCodeLink.error = err.message || String(err);
      renderClaudeCodeLink();
      failures++;
      await new Promise(res => setTimeout(res, Math.min(30000, 2000 * failures)));
    }
  }
};

/** A pack was turned on or off, or another matter was opened: when that changes which tools are offered, the
 *  connected app is told, and gets its "list changed" notice */
window.claudeCodeToolsMayHaveChanged = function claudeCodeToolsMayHaveChanged() {
  if (!claudeCodeLink.on || !claudeCodeLink.connected) return;
  if (claudeCodeTools().map(t => t.name).join(",") !== claudeToldTools) claudeHello().catch(() => {});
};

/** Edits on or off: the tool list Claude Code sees changes with it */
window.setClaudeCodeEdits = function setClaudeCodeEdits(allow) {
  claudeCodeLink.allowEdits = !!allow;
  claudeSaveSettings();
  if (claudeCodeLink.on) claudeHello().catch(() => {});
  renderClaudeCodeLink();
};

/** Adding files from this computer on or off (needs changes allowed) */
window.setClaudeCodeFiles = function setClaudeCodeFiles(allow) {
  claudeCodeLink.allowFiles = !!allow;
  claudeSaveSettings();
  if (claudeCodeLink.on) claudeHello().catch(() => {});
  renderClaudeCodeLink();
};

/** A new link token for the plugin; on this computer it's saved where the plugin looks (~/.supersuit) */
window.makeClaudeCodeToken = async function makeClaudeCodeToken() {
  const r = await fetch("/api/bridge/token", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ save: true }) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { notify(data.error || `Couldn't make a token (${r.status}).`, "error"); return null; }
  claudeCodeLink.token = data.token;
  claudeCodeLink.savedTo = data.savedTo;
  claudeCodeLink.url = data.url;
  claudeCodeLink.script = data.script || "";
  renderClaudeCodeLink();
  return data;
};

/** The app bar button and the dialog's live parts */
window.renderClaudeCodeLink = function renderClaudeCodeLink() {
  const btn = document.getElementById("claudeCodeButton");
  if (btn) {
    btn.textContent = !claudeCodeLink.on ? "Claude Code" : claudeCodeLink.connected ? "Claude Code: on" : "Claude Code: connecting";
    btn.classList.toggle("is-on", claudeCodeLink.on && claudeCodeLink.connected);
  }
  const chip = document.getElementById("claudeCodeStatus");
  if (chip) chip.hidden = !(claudeCodeLink.on && claudeCodeLink.connected);
  const box = document.getElementById("claudeCodeBox");
  if (!box) return;
  const state = box.querySelector(".cc-state");
  state.textContent = !claudeCodeLink.on ? "Off: Claude Code can't reach this case." : claudeCodeLink.connected
    ? `On: Claude Code can ${claudeCodeLink.allowEdits ? "read and change" : "read"} the case open here${claudeCodeLink.allowEdits && claudeCodeLink.allowFiles ? ", and add and save files on this computer" : ""}.` : `Connecting…${claudeCodeLink.error ? ` (${claudeCodeLink.error})` : ""}`;
  if (claudeCodeLink.on && claudeCodeLink.connected && claudeCodeLink.app) state.textContent += ` Last call from ${claudeAppLabel(claudeCodeLink.app)}.`;
  state.className = `cc-state ${claudeCodeLink.on && claudeCodeLink.connected ? "is-on" : ""}`;
  const files = box.querySelector("#claudeCodeFiles");
  if (files) { files.disabled = !claudeCodeLink.allowEdits; files.checked = claudeCodeLink.allowFiles; }
  const tok = box.querySelector(".cc-token");
  if (claudeCodeLink.token) {
    tok.hidden = false;
    tok.querySelector(".cc-token-saved").textContent = claudeCodeLink.savedTo
      ? `Saved for Claude Code on this computer (${claudeCodeLink.savedTo}). The plugin finds it there.`
      : "Not saved on this computer: set these before starting Claude Code.";
    tok.querySelector("code.cc-env").textContent = `SUPERSUIT_URL=${claudeCodeLink.url}\nSUPERSUIT_TOKEN=${claudeCodeLink.token}`;
  } else tok.hidden = true;
  // Other AI apps (#1442): what to paste for the one picked, with the token in it once one is made
  const pick = box.querySelector("#claudeCodeApp");
  if (pick) {
    // a link just made for one app: its token goes in the text, so that app gets its own
    const own = claudeCodeLink.newLink;
    const list = McpSetup.apps({ url: (own && own.url) || claudeCodeLink.url || location.origin, token: own ? own.token : claudeCodeLink.token, script: claudeCodeLink.script });
    const app = list.find(a => a.id === pick.value) || list[0];
    box.querySelector(".cc-app-setup").innerHTML = `${app.download ? `<p><a class="btn btn-primary cc-app-download" href="${esc(app.download)}" download>Download the extension</a></p>` : ""}<p>${esc(app.where)}</p><pre><code class="cc-app-text">${esc(app.text)}</code></pre>
      <button type="button" class="btn btn-small" onclick="copyClaudeCodeSetup(this, 'text')">Copy</button>
      ${app.note ? `<p class="muted">${esc(app.note)}</p>` : ""}
      ${app.more ? `<pre><code class="cc-app-more">${esc(app.more)}</code></pre><button type="button" class="btn btn-small" onclick="copyClaudeCodeSetup(this, 'more')">Copy</button>` : ""}
      ${own ? `<p class="cc-own-note">This text holds the token of the link <strong>${esc(own.name)}</strong>. It is shown only now: copy it before closing.</p>` : claudeCodeLink.token ? "" : `<p class="muted">Press <strong>Make a link token</strong> above and the token is filled in here, or make this app a link of its own below.</p>`}`;
  }
  const links = box.querySelector(".cc-links");
  if (links) {
    const rows = claudeCodeLink.links || [];
    links.innerHTML = rows.length ? rows.map(l => `<li class="cc-link"><span><strong>${esc(l.name)}</strong> <span class="muted">${l.readOnly ? "read only" : "follows the switches above"} · ${l.lastUsed ? `last used ${esc(new Date(l.lastUsed).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }))}` : "not used yet"}</span></span>
        <button type="button" class="btn btn-small" onclick="removeClaudeLink('${esc(l.id)}')" aria-label="Remove the link ${esc(l.name)}">Remove</button></li>`).join("") : `<li class="muted">None yet: every app uses the one token above.</li>`;
  }
  const list = box.querySelector(".cc-calls");
  list.innerHTML = claudeCodeLink.calls.length ? claudeCodeLink.calls.map(c => `<li class="cc-call is-${c.state}"><button type="button" class="cc-call-name cc-call-open" onclick="showClaudeCall('${esc(c.id)}')" title="See what this call asked for, what came back and what it changed">${esc(c.name)}</button> <span class="muted">${c.app ? `${esc(claudeAppLabel(c.app))} · ` : ""}${esc(new Date(c.at).toLocaleTimeString())}${c.state === "running" ? " · running" : ""}${c.undone ? " · undone" : ""}</span>${c.undoAt && !c.undone ? ` <button type="button" class="btn btn-small cc-call-undo" onclick="undoClaudeCall(${Number(c.undoAt)})" title="Puts the case back as it was before this change. Anything changed after it goes back too; the version you leave is kept in History.">Undo</button>` : ""}${c.note ? `<div class="cc-call-note">${esc(c.note)}</div>` : ""}${c.changes && c.changes.length ? `<div class="cc-call-note cc-call-changes">${esc(c.changes.slice(0, 3).map(AgentWatch.changeLine).join("; "))}${c.changes.length > 3 || c.moreChanges ? ` and ${c.changes.length - 3 + (c.moreChanges || 0)} more` : ""}</div>` : ""}</li>`).join("")
    : `<li class="muted">No calls yet.</li>`;
};

/** Copies the setup text shown for the picked app */
window.copyClaudeCodeSetup = async function copyClaudeCodeSetup(button, which) {
  const code = button.closest(".cc-app-setup").querySelector(which === "more" ? ".cc-app-more" : ".cc-app-text");
  try { await navigator.clipboard.writeText(code.textContent); button.textContent = "Copied"; }
  catch { const r = document.createRange(); r.selectNodeContents(code); const s = getSelection(); s.removeAllRanges(); s.addRange(r); button.textContent = "Selected: press Ctrl+C"; }
};

window.openClaudeCodeLink = function openClaudeCodeLink() {
  const box = document.createElement("div");
  box.id = "claudeCodeBox";
  box.className = "claude-code-box";
  box.innerHTML = `
    <p>Work on this case from <strong>Claude Code</strong>: it gets the same tools as SuperSuit's own assistant (read the documents, find responses, check the facts, draft…) and uses them on the case open in this tab.</p>
    <ol class="cc-steps">
      <li>In Claude Code, add the SuperSuit plugin:<pre><code>/plugin marketplace add swantech-stephen/SuperSuit
/plugin install supersuit@supersuit</code></pre></li>
      <li><button type="button" class="btn" onclick="makeClaudeCodeToken()">Make a link token</button> <span class="muted">(a new one replaces the old)</span>
        <div class="cc-token" hidden><p class="cc-token-saved"></p><pre><code class="cc-env"></code></pre></div></li>
      <li>Keep SuperSuit open with the link on, then ask Claude Code about your case.</li>
    </ol>
    <label class="cc-check"><input type="checkbox" id="claudeCodeOn" ${claudeCodeLink.on ? "checked" : ""} onchange="setClaudeCodeLink(this.checked)"> <span><strong>Connect Claude Code</strong> to this tab</span></label>
    <label class="cc-check"><input type="checkbox" id="claudeCodeEdits" ${claudeCodeLink.allowEdits ? "checked" : ""} onchange="setClaudeCodeEdits(this.checked)"> <span><strong>Let Claude Code change the case</strong>: each change is saved in History, so Undo takes it back. Off, it can only read.</span></label>
    <label class="cc-check"><input type="checkbox" id="claudeCodeFiles" ${claudeCodeLink.allowFiles ? "checked" : ""} onchange="setClaudeCodeFiles(this.checked)"> <span><strong>Let it add and save files on this computer</strong>: a file or folder you name goes through the same upload as a file you drop here, and a draft, the calendar or the chronology can be saved to a folder you name. Needs the switch above.</span></label>
    <p class="cc-state"></p>
    <details class="cc-apps">
      <summary>Another AI app: Cursor, Claude Desktop, VS Code, LM Studio…</summary>
      <p class="muted">Any app that speaks MCP can use the same link, with the same two switches above. It reaches SuperSuit on this computer; nothing goes through another service.</p>
      <label>App <select id="claudeCodeApp" onchange="renderClaudeCodeLink()">${McpSetup.apps().filter(a => a.id !== "claude-code").map(a => `<option value="${esc(a.id)}">${esc(a.app)}</option>`).join("")}</select></label>
      <div class="cc-app-setup"></div>
      <h3 class="cc-heading">A link of its own for one app</h3>
      <p class="muted">Its own token, so you can remove one app without cutting the others, and its name beside what it does. Tick read only and that app can never change the case, whatever the switches above say.</p>
      <ul class="cc-links"></ul>
      <div class="cc-link-add">
        <label>Name <input type="text" id="claudeLinkName" maxlength="40" placeholder="Cursor"></label>
        <label class="cc-check"><input type="checkbox" id="claudeLinkReadOnly"> <span>Read only</span></label>
        <button type="button" class="btn" onclick="addClaudeLink()">Make a link</button>
      </div>
      <p class="cc-link-error" role="alert"></p>
    </details>
    <h3 class="cc-heading">Recent calls <button type="button" class="btn btn-small cc-watch" onclick="openAgentView()" title="Opens a window of its own that shows each call as it happens: what was asked, the pages it looked at, what came back and what changed">Watch in its own window</button></h3>
    <p class="muted cc-history">Press a call's name to see what it asked for, what came back and what it changed.</p>
    <p class="muted cc-history">Each change is its own entry in History, named for the app that made it. <button type="button" class="btn btn-small" onclick="openCaseHistory()">Open History</button></p>
    <ul class="cc-calls"></ul>`;
  openDialog({ title: "Claude Code", content: box, actions: [{ label: "Close", value: "close" }] });
  claudeCodeLink.newLink = null;
  renderClaudeCodeLink();
  if (!document.body.classList.contains("is-demo")) loadClaudeLinks();
};

/** Undo beside a call (#1445): the case as it was before that change, by the same restore History uses. Changes
 *  made after it go back with it, so those calls are marked undone too. */
window.undoClaudeCall = async function undoClaudeCall(at) {
  const done = await undoAgentRun(at);
  if (!done) return;
  for (const c of claudeCodeLink.calls) if (c.undoAt && c.undoAt >= at) c.undone = true;
  renderClaudeCodeLink();
};

/** The links made for single apps (#1445) */
window.loadClaudeLinks = async function loadClaudeLinks() {
  try {
    const r = await fetch("/api/bridge/links");
    if (r.ok) claudeCodeLink.links = (await r.json()).links || [];
  } catch {}
  renderClaudeCodeLink();
};

/** A link of its own for the app named: the setup text above then carries its token, shown once */
window.addClaudeLink = async function addClaudeLink() {
  const box = document.getElementById("claudeCodeBox");
  const error = box.querySelector(".cc-link-error");
  const picked = box.querySelector("#claudeCodeApp");
  const name = box.querySelector("#claudeLinkName").value.trim() || (picked ? picked.selectedOptions[0].textContent : "");
  error.textContent = "";
  let data = null;
  try {
    const r = await fetch("/api/bridge/links", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, readOnly: box.querySelector("#claudeLinkReadOnly").checked }) });
    data = await r.json();
  } catch { data = { error: "Couldn't reach SuperSuit." }; }
  if (!data || data.error || !data.token) { error.textContent = (data && data.error) || "Couldn't make the link."; return; }
  claudeCodeLink.newLink = { name: data.link.name, token: data.token, url: data.url };
  box.querySelector("#claudeLinkName").value = "";
  await loadClaudeLinks();
};

/** That app's token stops working; the others carry on */
window.removeClaudeLink = async function removeClaudeLink(id) {
  const link = (claudeCodeLink.links || []).find(l => l.id === id);
  try { await fetch(`/api/bridge/links/${encodeURIComponent(id)}`, { method: "DELETE" }); } catch {}
  if (link && claudeCodeLink.newLink && claudeCodeLink.newLink.name === link.name) claudeCodeLink.newLink = null;
  await loadClaudeLinks();
};

/** On start: reconnect if the link was on last time */
window.initClaudeCodeLink = function initClaudeCodeLink() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(CLAUDE_LINK_KEY) || "null"); } catch {}
  claudeCodeLink.allowEdits = !!(saved && saved.allowEdits);
  claudeCodeLink.allowFiles = !!(saved && saved.allowFiles);
  renderClaudeCodeLink();
  if (saved && saved.on && !document.body.classList.contains("is-demo")) setClaudeCodeLink(true);
};
