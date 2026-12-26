// Server-only: connectors (#1450). Keeps each person's connectors (the header's value encrypted, like their AI
// keys), asks each one for its tools, and makes the calls. Every request goes through the server's logged fetch, so
// it shows in Privacy & network and offline mode blocks a connector outside this computer and network.
"use strict";
const McpConnectors = require("./mcp-connectors");
const NetworkLog = require("./network-log");

const TOOLS_MS = 60000;   // how long a connector's tool list is kept

/**
 * store: { get(userId) → [connector], set(userId, list) } (async)
 * mayUseLocal(req): may this request add a connector on this computer or network (from this computer, or an admin)
 */
function create({ store, fetch = (...a) => globalThis.fetch(...a), now = () => Date.now() }) {
  const cache = new Map();   // `${userId}:${id}` → { at, tools }
  const forget = userId => { for (const k of cache.keys()) if (k.startsWith(`${userId}:`)) cache.delete(k); };
  const clientFor = c => McpConnectors.client(c, { fetch });

  async function list(userId) { return ((await store.get(userId)) || []).map(McpConnectors.forPage); }

  async function save(userId, input, { localOk = false } = {}) {
    const all = (await store.get(userId)) || [];
    const old = all.find(c => c.id === String(input && input.id || ""));
    // editing without typing the key again keeps the saved one
    const merged = old ? { ...old, ...input, headerValue: input.headerValue ? input.headerValue : (input.headerName === "" ? "" : old.headerValue) } : input;
    const r = McpConnectors.clean(merged, all.filter(c => c !== old));
    if (r.error) return { error: r.error };
    if (!localOk && NetworkLog.isLocalHost(NetworkLog.hostOf(r.connector.url))) return { error: "A connector on this computer or network can be added only from the computer SuperSuit runs on, or by an admin." };
    if (!old && all.length >= McpConnectors.MAX_CONNECTORS) return { error: `SuperSuit keeps up to ${McpConnectors.MAX_CONNECTORS} connectors. Remove one first.` };
    const next = old ? all.map(c => (c === old ? r.connector : c)) : [...all, r.connector];
    await store.set(userId, next);
    forget(userId);
    return { connector: McpConnectors.forPage(r.connector) };
  }

  async function remove(userId, id) {
    const all = (await store.get(userId)) || [];
    const next = all.filter(c => c.id !== String(id));
    if (next.length === all.length) return { error: "No connector with that name." };
    await store.set(userId, next);
    forget(userId);
    return { ok: true };
  }

  async function toolsOf(userId, c) {
    const key = `${userId}:${c.id}`;
    const hit = cache.get(key);
    if (hit && now() - hit.at < TOOLS_MS) return hit.tools;
    const tools = await clientFor(c).list();
    cache.set(key, { at: now(), tools });
    return tools;
  }

  /** Every tool the person's connectors offer now, and which connectors couldn't be reached */
  async function tools(userId) {
    const out = [];
    const problems = [];
    for (const c of ((await store.get(userId)) || []).filter(x => x.on !== false)) {
      try { out.push(...McpConnectors.offered(c, await toolsOf(userId, c))); }
      catch (err) { problems.push({ connector: c.name, error: err.message || String(err) }); }
    }
    return { tools: out, problems };
  }

  async function test(userId, id) {
    const c = ((await store.get(userId)) || []).find(x => x.id === String(id));
    if (!c) return { error: "No connector with that name." };
    cache.delete(`${userId}:${c.id}`);
    try {
      const all = await toolsOf(userId, c);
      const readOnly = all.filter(t => t.annotations && t.annotations.readOnlyHint === true).length;
      return { ok: true, tools: all.length, readOnly, names: all.slice(0, 40).map(t => String(t.name)) };
    } catch (err) { return { error: err.message || String(err) }; }
  }

  /** Runs one offered tool. A tool that may act is refused unless the person let its connector act. */
  async function call(userId, name, args) {
    for (const c of ((await store.get(userId)) || []).filter(x => x.on !== false)) {
      if (!String(name).startsWith(`${c.id}__`)) continue;
      let all;
      try { all = await toolsOf(userId, c); } catch (err) { return { error: err.message || String(err), connector: c.name }; }
      const hit = McpConnectors.offered({ ...c, act: true }, all).find(t => t.name === name);
      if (!hit) continue;
      if (!hit.readOnly && !c.act) return { error: `${c.name} doesn't mark ${hit.tool} as read-only, and this connector isn't allowed to act. Turn on "Let it act" for ${c.name} in Settings → Connectors.`, connector: c.name };
      try { return { ...(await clientFor(c).call(hit.tool, args)), connector: c.name, tool: hit.tool }; }
      catch (err) { return { error: err.message || String(err), connector: c.name }; }
    }
    return { error: `No connector offers ${String(name)}. It may be switched off.` };
  }

  function mount(app, { requireAuth, json, mayUseLocal }) {
    const uid = req => req.user.id;
    app.get("/api/connectors", requireAuth, async (req, res) => res.json({ connectors: await list(uid(req)) }));
    app.post("/api/connectors", requireAuth, json, async (req, res) => { const r = await save(uid(req), req.body || {}, { localOk: mayUseLocal(req) }); res.status(r.error ? 400 : 200).json(r); });
    app.delete("/api/connectors/:id", requireAuth, async (req, res) => { const r = await remove(uid(req), req.params.id); res.status(r.error ? 404 : 200).json(r); });
    app.get("/api/connectors/tools", requireAuth, async (req, res) => res.json(await tools(uid(req))));
    app.post("/api/connectors/test", requireAuth, json, async (req, res) => res.json(await test(uid(req), req.body && req.body.id)));
    app.post("/api/connectors/call", requireAuth, json, async (req, res) => res.json(await call(uid(req), String(req.body && req.body.name || ""), req.body && req.body.arguments)));
  }

  return { list, save, remove, tools, test, call, mount };
}

module.exports = { create };
