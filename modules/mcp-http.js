// Server-only: SuperSuit as an MCP server at an address (#1442). An AI app that connects by address (Cursor, Claude
// Desktop, VS Code, LM Studio, Gemini CLI, Codex) posts JSON-RPC to /mcp with the link token as its bearer token,
// and gets the same tools, documents and rules as Claude Code's plugin: this runs the plugin's own script
// (claude-code-plugin/supersuit-mcp.js) with an api() that asks the bridge here instead of over HTTP.
// One message, or a list of them, in; JSON out (no event stream: the script never needs to call the app back).
"use strict";
const crypto = require("crypto");
const Mcp = require("../claude-code-plugin/supersuit-mcp.js");

const MAX_SESSIONS = 200;
const SESSION_MS = 24 * 3600 * 1000;

/** The script's api() for one person, answered by the bridge in this process */
function apiFor(bridge, userId, appName = () => "", link = null, update = null, isLocal = false, problems = null) {
  // link: a link of its own for one app (#1445): its name is what the tab shows, and read only is kept here
  const readOnly = !!(link && link.readOnly);
  return async (method, route, body) => {
    if (route === "/api/bridge/status") return bridge.status(userId, { readOnly });
    if (route === "/api/bridge/tools") return { ...bridge.status(userId, { readOnly }), tools: bridge.tools(userId, { readOnly }) };
    if (route === "/api/bridge/prompts") return { prompts: bridge.prompts ? bridge.prompts(userId, { readOnly }) : [] };
    if (route === "/api/bridge/call") return { result: await bridge.call(userId, String(body && body.name || ""), body && body.arguments, { app: link && link.name || appName(), readOnly }) };
    // The version tag and update in place (#1484), for an app on this computer
    if (problems && route === "/api/bridge/problems") return { problems: problems.list(userId) };
    if (update && route.startsWith("/api/bridge/version")) return /[?&]check=/.test(route) ? update.check() : update.info();
    if (update && route === "/api/bridge/update") {
      if (readOnly) return { error: "This link is read only, so it may not update SuperSuit." };
      if (!isLocal) return { error: "Only an app on the computer SuperSuit runs on may update it." };
      return update.update(body || {});
    }
    return { error: `SuperSuit has no ${route}.` };
  };
}

/** A page on another site must not reach this even with a token: an Origin, when sent, has to be this computer or this server */
function originOk(req) {
  const origin = String(req.headers.origin || "");
  if (!origin || origin === "null") return true;
  let host;
  try { host = new URL(origin).host; } catch { return false; }
  return host === String(req.headers.host || "") || /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
}

const local = req => /^(::1|(::ffff:)?127\.\d+\.\d+\.\d+)$/.test(String(req.socket && req.socket.remoteAddress || ""));

const WATCH_MS = 5000;
const MAX_STREAMS = 8;   // open event streams for one person

function create({ bridge, update = null, problems = null, now = () => Date.now(), watchMs = WATCH_MS }) {
  const sessions = new Map();   // id → { user, client, seen }
  const streams = new Map();    // user → how many event streams are open

  /** Tells an app when what it is offered changes (#1457): the person turned a switch, connected the tab, turned a
   *  pack on. send gets each notification; returns the function that stops it. */
  function listen(userId, link, send, { every = watchMs } = {}) {
    const readOnly = !!(link && link.readOnly);
    const names = () => [bridge.tools(userId, { readOnly }).map(t => t.name).join(","), (bridge.prompts ? bridge.prompts(userId, { readOnly }) : []).map(p => p.name).join(",")];
    let last = names();
    const timer = setInterval(() => {
      let next;
      try { next = names(); } catch { return; }
      if (next[0] !== last[0]) { send({ jsonrpc: "2.0", method: "notifications/tools/list_changed" }); send({ jsonrpc: "2.0", method: "notifications/resources/list_changed" }); }
      if (next[1] !== last[1]) send({ jsonrpc: "2.0", method: "notifications/prompts/list_changed" });
      last = next;
    }, every);
    if (timer.unref) timer.unref();
    return () => clearInterval(timer);
  }

  function session(req, userId) {
    const id = String(req.headers["mcp-session-id"] || "");
    const s = id && sessions.get(id);
    if (!s || s.user !== userId || now() - s.seen > SESSION_MS) return null;
    s.seen = now();
    return { id, ...s };
  }
  function open(userId, client) {
    for (const [k, s] of sessions) if (now() - s.seen > SESSION_MS) sessions.delete(k);
    while (sessions.size >= MAX_SESSIONS) sessions.delete(sessions.keys().next().value);
    const id = crypto.randomBytes(16).toString("hex");
    sessions.set(id, { user: userId, client, seen: now() });
    return id;
  }

  /** POST /mcp: { status, headers, body } for a message or a list of them */
  async function post(req, userId) {
    if (!originOk(req)) return { status: 403, body: { error: "SuperSuit's MCP address answers apps on this computer, not web pages on other sites." } };
    const input = req.body;
    const list = Array.isArray(input) ? input : [input];
    if (!list.length || list.some(m => !m || typeof m !== "object" || m.jsonrpc !== "2.0")) {
      return { status: 400, body: { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Send a JSON-RPC 2.0 message." } } };
    }
    const had = session(req, userId);
    // add_file reads a path on this computer, so only an app on this computer is offered it
    let server = null;
    server = Mcp.create({ api: apiFor(bridge, userId, () => (server ? server.clientName() : ""), req.bridgeLink, update, local(req), problems), client: had ? had.client : "", files: local(req) && !(req.bridgeLink && req.bridgeLink.readOnly),
      problems: !!problems, version: !!update, update: !!update && local(req) && !(req.bridgeLink && req.bridgeLink.readOnly) });
    const headers = {};
    const out = [];
    for (const msg of list) {
      const answer = await server.handle(msg);
      if (msg.method === "initialize" && answer && answer.result) headers["Mcp-Session-Id"] = open(userId, server.clientName());
      if (answer) out.push(answer);
    }
    if (!out.length) return { status: 202, headers, body: null };
    return { status: 200, headers, body: Array.isArray(input) ? out : out[0] };
  }

  function close(req, userId) {
    const s = session(req, userId);
    if (s) sessions.delete(s.id);
    return { status: s ? 204 : 404, body: null };
  }

  /** Mounts /mcp on the app. auth sets req.bridgeUser from the link token; json reads the body. */
  function mount(app, { auth, json, callMs = 0 }) {
    const send = (res, r) => { for (const [k, v] of Object.entries(r.headers || {})) res.set(k, v); return r.body == null ? res.status(r.status).end() : res.status(r.status).json(r.body); };
    app.post("/mcp", auth, json, async (req, res) => {
      if (callMs) req.setTimeout(callMs + 60000);
      send(res, await post(req, req.bridgeUser));
    });
    // An app that asks for an event stream gets one, for "the list changed" notices only: each request is still
    // answered directly. Anything else that GETs the address is told there is nothing to read.
    app.get("/mcp", auth, (req, res) => {
      const open = streams.get(req.bridgeUser) || 0;
      if (!/text\/event-stream/.test(String(req.headers.accept || "")) || !originOk(req) || open >= MAX_STREAMS) {
        return res.status(405).set("Allow", "POST, DELETE").json({ error: "SuperSuit answers each request directly. Ask for text/event-stream to hear when the tools change." });
      }
      streams.set(req.bridgeUser, open + 1);
      res.status(200).set({ "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive", "X-Accel-Buffering": "no" });
      res.flushHeaders();
      res.write(": connected\n\n");
      const stop = listen(req.bridgeUser, req.bridgeLink, msg => res.write(`event: message\ndata: ${JSON.stringify(msg)}\n\n`));
      const ping = setInterval(() => res.write(": ping\n\n"), 25000);
      if (ping.unref) ping.unref();
      req.on("close", () => { stop(); clearInterval(ping); const left = (streams.get(req.bridgeUser) || 1) - 1; if (left > 0) streams.set(req.bridgeUser, left); else streams.delete(req.bridgeUser); });
    });
    app.delete("/mcp", auth, (req, res) => send(res, close(req, req.bridgeUser)));
  }

  return { post, close, mount, listen, sessions, streams };
}

module.exports = { create, apiFor, originOk };
