// Claude Code bridge (#612): lets Claude Code (or any MCP host) use SuperSuit's own agent tools on the case open in
// the browser. The server holds one queue per user: the MCP script (claude-code-plugin/supersuit-mcp.js) posts a
// tool call, the open SuperSuit tab picks it up with a long poll, runs it with the same tools the chat agent and the
// buttons use, and posts the result back. Nothing touches the case except through the tab, so its edits land in
// History like the chat agent's. Dual-format, no DOM code: server.js and the tests use it.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ClaudeBridge = factory();
})(typeof self !== "undefined" ? self : this, function () {
  const TAB_GONE_MS = 45000;      // a tab that hasn't polled for this long is gone
  const POLL_MS = 25000;          // how long a tab's poll waits for a call
  const CALL_MS = 15 * 60000;     // how long a call waits for its result (subagents can take a while)
  const MAX_TOOLS = 600;
  const MAX_PROMPTS = 600;
  const str = v => (v == null ? "" : String(v));

  /** Tool list from a tab, cleaned: [{ name, description, inputSchema, edits }] */
  function cleanTools(list) {
    const seen = new Set();
    return (Array.isArray(list) ? list : []).filter(t => t && /^[a-z][a-z0-9_]{1,63}$/.test(str(t.name)) && !seen.has(t.name) && seen.add(t.name))
      .slice(0, MAX_TOOLS).map(t => ({
        name: t.name,
        description: str(t.description).slice(0, 2000),
        inputSchema: t.inputSchema && typeof t.inputSchema === "object" && t.inputSchema.type === "object" ? t.inputSchema : { type: "object", properties: {} },
        edits: !!t.edits,
        ...(t.core ? { core: true } : {}),
        ...(t.internal ? { internal: true } : {})
      }));
  }

  /** The tools a matter's off packs put away, from a tab: { tool_name: { id, label } } */
  function cleanPacksOff(map) {
    const out = {};
    Object.entries(map && typeof map === "object" && !Array.isArray(map) ? map : {}).slice(0, MAX_TOOLS).forEach(([name, p]) => {
      const id = str(p && p.id).replace(/[^a-z0-9-]/g, "").slice(0, 30), label = str(p && p.label).replace(/[^\w ,'&-]/g, "").trim().slice(0, 60);
      if (/^[a-z][a-z0-9_]{1,63}$/.test(name) && id && label) out[name] = { id, label };
    });
    return out;
  }

  /** An app's own name, as plain short text */
  const cleanApp = v => str(v).replace(/[^\w .()/-]/g, "").trim().slice(0, 40);

  /** Prompts from a tab (its skills, #1443), cleaned: [{ name, title, description, text }] */
  function cleanPrompts(list) {
    const seen = new Set();
    return (Array.isArray(list) ? list : []).filter(p => p && /^[a-z0-9][a-z0-9_-]{1,63}$/.test(str(p.name)) && str(p.text).trim() && !seen.has(p.name) && seen.add(p.name))
      .slice(0, MAX_PROMPTS).map(p => ({ name: p.name, title: str(p.title).slice(0, 120), description: str(p.description).slice(0, 600), text: str(p.text).slice(0, 4000),
        // the tools the skill uses, so a read-only link (#1445) isn't offered a skill it couldn't finish
        ...(Array.isArray(p.tools) ? { tools: p.tools.map(str).filter(t => /^[a-z][a-z0-9_]{1,63}$/.test(t)).slice(0, 40) } : {}) }));
  }

  function create({ now = () => Date.now(), timers = { setTimeout, clearTimeout } } = {}) {
    const users = new Map();
    let seq = 0;
    const user = id => {
      const k = str(id);
      if (!users.has(k)) users.set(k, { tools: [], prompts: [], caseTitle: "", allowEdits: false, seen: 0, queue: [], pollers: [], pending: new Map() });
      return users.get(k);
    };
    const connected = u => u.seen && now() - u.seen < TAB_GONE_MS;
    const forTab = c => ({ id: c.id, name: c.name, arguments: c.arguments, ...(c.app ? { app: c.app } : {}) });

    /** The tab says it's open and what it offers */
    function hello(userId, { tools, caseTitle, allowEdits, prompts, packsOff } = {}) {
      const u = user(userId);
      u.tools = cleanTools(tools);
      u.packsOff = cleanPacksOff(packsOff);
      u.prompts = cleanPrompts(prompts);
      u.caseTitle = str(caseTitle).slice(0, 200);
      u.allowEdits = !!allowEdits;
      u.seen = now();
      return { ok: true, tools: u.tools.length };
    }

    /** The tab turned the link off */
    function bye(userId) {
      const u = user(userId);
      u.seen = 0;
      u.tools = [];
      u.prompts = [];
      for (const p of u.pollers.splice(0)) p.resolve(null);
      for (const c of u.queue.splice(0)) c.resolve({ error: "SuperSuit stopped the Claude Code link." });
      return { ok: true };
    }

    /** A link of its own for one app can be read only (#1445): it never gets a tool that changes the case, or the
     *  script's file tools, whatever the tab's switches say */
    const offered = (u, readOnly) => (readOnly ? u.tools.filter(t => !t.edits && !t.internal) : u.tools);

    function status(userId, { readOnly = false } = {}) {
      const u = user(userId);
      return { connected: !!connected(u), caseTitle: u.caseTitle, allowEdits: u.allowEdits && !readOnly, ...(readOnly ? { readOnly: true } : {}), tools: offered(u, readOnly).filter(t => !t.internal).length, waiting: u.queue.length, running: u.pending.size, ...(u.app ? { app: u.app, appSeen: u.appSeen } : {}) };
    }

    const tools = (userId, { readOnly = false } = {}) => { const u = user(userId); return connected(u) ? offered(u, readOnly) : []; };
    const prompts = (userId, { readOnly = false } = {}) => {
      const u = user(userId);
      if (!connected(u)) return [];
      if (!readOnly) return u.prompts;
      const have = new Set(offered(u, true).map(t => t.name));
      return u.prompts.filter(p => Array.isArray(p.tools) && p.tools.every(t => have.has(t)));
    };

    /** The tab waits for the next call (resolves with { id, name, arguments } or null after POLL_MS) */
    function next(userId, { wait = POLL_MS } = {}) {
      const u = user(userId);
      u.seen = now();
      const c = u.queue.shift();
      if (c) { u.pending.set(c.id, c); return Promise.resolve(forTab(c)); }
      const p = {};
      p.promise = new Promise(resolve => {
        p.resolve = v => { timers.clearTimeout(p.timer); resolve(v); };
        p.timer = timers.setTimeout(() => { u.pollers = u.pollers.filter(x => x !== p); u.seen = now(); resolve(null); }, wait);
        u.pollers.push(p);
      });
      return p.promise;
    }

    /** The tab's poll ended before it got an answer (the tab reloaded or closed): don't hand it a call */
    function drop(userId, promise) {
      const u = user(userId);
      const p = u.pollers.find(x => x.promise === promise);
      if (!p) return false;
      u.pollers = u.pollers.filter(x => x !== p);
      p.resolve(null);
      return true;
    }

    /** A call was handed to a poll whose connection had gone: put it back at the front of the line */
    function giveBack(userId, id) {
      const u = user(userId);
      const c = u.pending.get(str(id));
      if (!c) return false;
      u.pending.delete(c.id);
      const p = u.pollers.shift();
      if (p) { u.pending.set(c.id, c); p.resolve({ id: c.id, name: c.name, arguments: c.arguments }); }
      else u.queue.unshift(c);
      return true;
    }

    /** The tab's answer to a call */
    function result(userId, id, value) {
      const u = user(userId);
      u.seen = now();
      const c = u.pending.get(str(id));
      if (!c) return { ok: false, error: "No call waiting with that id (it may have timed out)." };
      u.pending.delete(c.id);
      c.resolve(value === undefined ? { ok: true } : value);
      return { ok: true };
    }

    /** Claude Code calls a tool: resolves with the tool's result, or { error } */
    function call(userId, name, args, { wait = CALL_MS, app = "", readOnly = false } = {}) {
      const u = user(userId);
      if (!connected(u)) return Promise.resolve({ error: "SuperSuit isn't connected. Open SuperSuit in your browser and turn on AI settings → Connect Claude Code." });
      const tool = u.tools.find(t => t.name === name);
      if (tool && readOnly && (tool.edits || tool.internal)) return Promise.resolve({ error: `This app's link to SuperSuit is read only, and ${str(name)} changes the case or its files. The person can make it a link that may change the case in SuperSuit (Settings → Claude Code → Another AI app).` });
      // A tool the matter has put away with its pack: say which, and how to get it
      const pack = !tool && u.packsOff && u.packsOff[name];
      if (pack) return Promise.resolve({ error: `${str(name)} is in the ${pack.label} pack, which is off for this matter. Turn it on first: manage_packs with turn_on "${pack.id}"${u.allowEdits ? "" : " (the person has to allow changes, or turn it on in Case → More → Packs)"}.` });
      if (!tool) return Promise.resolve({ error: `SuperSuit has no tool called ${str(name)}${u.allowEdits ? "" : " (or it changes the case, and SuperSuit allows Claude Code to read only: turn on \"Let Claude Code change the case\")"}.` });
      return new Promise(resolve => {
        // app: the name the AI app gave itself ("claude-code", "cursor"), shown beside the call in the tab (#1445)
        const c = { id: `c${++seq}`, name, arguments: args && typeof args === "object" ? args : {}, app: cleanApp(app) };
        if (c.app) { u.app = c.app; u.appSeen = now(); }
        c.timer = timers.setTimeout(() => {
          u.queue = u.queue.filter(x => x !== c);
          u.pending.delete(c.id);
          resolve({ error: `SuperSuit didn't answer within ${Math.round(wait / 60000)} minutes.` });
        }, wait);
        c.resolve = v => { timers.clearTimeout(c.timer); resolve(v); };
        const p = u.pollers.shift();
        if (p) { u.pending.set(c.id, c); p.resolve(forTab(c)); }
        else u.queue.push(c);
      });
    }

    return { hello, bye, status, tools, prompts, next, result, call, drop, giveBack };
  }

  return { create, cleanTools, cleanPrompts, cleanPacksOff, cleanApp, TAB_GONE_MS, POLL_MS, CALL_MS };
});
