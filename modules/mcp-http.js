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
function apiFor(bridge, userId, appName = () => "", link = null) {
  // link: a link of its own for one app (#1445): its name is what the tab shows, and read only is kept here
  const readOnly = !!(link && link.readOnly);
  return async (method, route, body) => {
    if (route === "/api/bridge/status") return bridge.status(userId, { readOnly });
    if (route === "/api/bridge/tools") return { ...bridge.status(userId, { readOnly }), tools: bridge.tools(userId, { readOnly }) };
    if (route === "/api/bridge/prompts") return { prompts: bridge.prompts ? bridge.prompts(userId, { readOnly }) : [] };
    if (route === "/api/bridge/call") return { result: await bridge.call(userId, String(body && body.name || ""), body && body.arguments, { app: link && link.name || appName(), readOnly }) };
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

function create({ bridge, now = () => Date.now() }) {
  const sessions = new Map();   // id → { user, client, seen }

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
    server = Mcp.create({ api: apiFor(bridge, userId, () => (server ? server.clientName() : ""), req.bridgeLink), client: had ? had.client : "", files: local(req) && !(req.bridgeLink && req.bridgeLink.readOnly) });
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
    // No stream from the server to the app: an app that asks for one is told so, as the protocol allows
    app.get("/mcp", auth, (req, res) => res.status(405).set("Allow", "POST, DELETE").json({ error: "SuperSuit answers each request directly; it has no event stream." }));
    app.delete("/mcp", auth, (req, res) => send(res, close(req, req.bridgeUser)));
  }

  return { post, close, mount, sessions };
}

module.exports = { create, apiFor, originOk };
