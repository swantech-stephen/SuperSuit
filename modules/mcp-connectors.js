// Shared (browser + Node): connectors (#1450). An MCP server the person adds by address, whose tools SuperSuit's own
// assistant can use. Pure: what a connector is, how its tools are named and offered, how its replies are read, and
// a small MCP client over an injected fetch (the server gives it the logged fetch, so offline mode applies).
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.McpConnectors = factory();
})(typeof self !== "undefined" ? self : this, function () {
  const str = v => (v == null ? "" : String(v));
  const MAX_CONNECTORS = 12;
  const MAX_TOOLS = 60;          // per connector
  const MAX_TEXT = 30000;        // characters of one reply kept
  const HEADER = /^[A-Za-z][A-Za-z0-9-]{0,39}$/;

  /** "My Calendar" → "my_calendar" */
  const slug = name => str(name).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^(\d)/, "c$1").slice(0, 20) || "connector";

  /** What the person typed → { connector } or { error } */
  function clean(input, others = []) {
    const name = str(input && input.name).replace(/\s+/g, " ").trim().slice(0, 40);
    if (!name) return { error: "Give the connector a name." };
    let url;
    try { url = new URL(str(input.url).trim()); } catch { return { error: "That address isn't a web address. It looks like https://example.com/mcp." }; }
    if (!/^https?:$/.test(url.protocol)) return { error: "The address has to start with http:// or https://." };
    const id = slug(name);
    if (others.some(o => o.id === id && o.id !== str(input.id))) return { error: `There is already a connector called ${name}.` };
    const headerName = str(input.headerName).trim();
    const headerValue = str(input.headerValue).trim();
    if (headerName && !HEADER.test(headerName)) return { error: "The header's name can have letters, digits and hyphens only (for example Authorization)." };
    if (headerValue && !headerName) return { error: "Give the header's name too (for example Authorization)." };
    if (/[\r\n]/.test(headerValue) || headerValue.length > 2000) return { error: "The header's value has to be one line." };
    return { connector: { id, name, url: url.href, headerName, headerValue, on: input.on !== false, act: !!input.act } };
  }

  /** A connector's tool as the assistant sees it: named for the connector, so two connectors' tools can't collide */
  function toolName(connectorId, tool) {
    const t = str(tool).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "tool";
    return `${connectorId}__${t}`.slice(0, 64);
  }

  /** tools/list result → what SuperSuit offers: [{ name, tool, connector, description, parameters, readOnly }] */
  function offered(connector, tools) {
    const seen = new Set();
    return (Array.isArray(tools) ? tools : []).filter(t => t && str(t.name)).slice(0, MAX_TOOLS).map(t => {
      const readOnly = !!(t.annotations && t.annotations.readOnlyHint === true);
      return {
        name: toolName(connector.id, t.name), tool: str(t.name), connector: connector.id, readOnly,
        description: `[${connector.name}, a connector outside SuperSuit] ${str(t.description).replace(/\s+/g, " ").trim().slice(0, 900) || str(t.name)}`,
        parameters: t.inputSchema && typeof t.inputSchema === "object" && t.inputSchema.type === "object" ? t.inputSchema : { type: "object", properties: {} }
      };
    }).filter(t => /^[a-z][a-z0-9_]{1,63}$/.test(t.name) && !seen.has(t.name) && seen.add(t.name))
      // a tool that may do something is offered only when the person let this connector act
      .filter(t => t.readOnly || connector.act);
  }

  /** tools/call result → { text, isError } */
  function resultText(result) {
    const parts = (result && Array.isArray(result.content) ? result.content : []).map(c => (c && c.type === "text" ? str(c.text) : c && c.type ? `[${c.type} content left out]` : "")).filter(Boolean);
    let text = parts.join("\n").trim();
    if (!text && result && result.structuredContent !== undefined) text = JSON.stringify(result.structuredContent, null, 1);
    if (text.length > MAX_TEXT) text = `${text.slice(0, MAX_TEXT)}\n… (cut at ${MAX_TEXT} characters)`;
    return { text: text || "(no text came back)", isError: !!(result && result.isError) };
  }

  /** A reply body (JSON, or an event stream of "data:" lines) → the JSON-RPC message with this id */
  function parseReply(body, contentType, id) {
    const text = str(body);
    const pick = msg => (Array.isArray(msg) ? msg.find(m => m && m.id === id) : msg) || null;
    if (/text\/event-stream/i.test(str(contentType))) {
      let found = null;
      for (const block of text.split(/\r?\n\r?\n/)) {
        const data = block.split(/\r?\n/).filter(l => l.startsWith("data:")).map(l => l.slice(5).replace(/^ /, "")).join("\n");
        if (!data) continue;
        try { const m = pick(JSON.parse(data)); if (m && m.id === id) found = m; } catch {}
      }
      return found;
    }
    try { return pick(JSON.parse(text)); } catch { return null; }
  }

  /**
   * A small MCP client for one connector over streamable HTTP. fetch is injected.
   *   list() → tools; call(tool, args) → { text, isError }. Each throws an Error with a plain message.
   */
  function client(connector, { fetch, timeoutMs = 60000, name = "supersuit", version = "1" } = {}) {
    let session = "";
    let seq = 0;
    let ready = false;
    async function post(method, params, notify = false) {
      const id = notify ? undefined : ++seq;
      // its key when it has one; else the sign-in kept for it (#1466)
      const hasKey = !!(connector.headerName && connector.headerValue);
      const auth = hasKey ? { [connector.headerName]: connector.headerValue } : connector.oauth && connector.oauth.access ? { Authorization: `Bearer ${connector.oauth.access}` } : {};
      const ctl = typeof AbortController === "function" ? new AbortController() : null;
      const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
      let res;
      try {
        res = await fetch(connector.url, {
          method: "POST", signal: ctl ? ctl.signal : undefined,
          headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-06-18",
            ...(session ? { "Mcp-Session-Id": session } : {}), ...auth },
          body: JSON.stringify({ jsonrpc: "2.0", ...(notify ? {} : { id }), method, ...(params === undefined ? {} : { params }) })
        });
      } catch (err) {
        if (err && err.offline) throw err;
        throw new Error(err && err.name === "AbortError" ? `${connector.name} didn't answer in ${Math.round(timeoutMs / 1000)} seconds.` : `Couldn't reach ${connector.name} (${err && (err.cause && err.cause.code || err.message) || "no connection"}).`);
      } finally { if (timer) clearTimeout(timer); }
      const sid = res.headers && res.headers.get && res.headers.get("mcp-session-id");
      if (sid) session = sid;
      if (notify) return null;
      if (res.status === 401 && !hasKey) {
        // A service that wants a sign-in, not a key: the server can walk it (mcp-oauth.js)
        const err = new Error(connector.oauth && connector.oauth.access ? `${connector.name} needs you to sign in again.` : `${connector.name} asks you to sign in.`);
        err.needsSignIn = true;
        err.wwwAuthenticate = str(res.headers && res.headers.get && res.headers.get("www-authenticate"));
        throw err;
      }
      if (res.status === 401 || res.status === 403) throw new Error(`${connector.name} refused the request (${res.status}). ${hasKey ? "Check its header name and key." : "The account you signed in with may not be allowed to use it."}`);
      if (!res.ok) throw new Error(`${connector.name} answered ${res.status}.`);
      const msg = parseReply(await res.text(), res.headers && res.headers.get && res.headers.get("content-type"), id);
      if (!msg) throw new Error(`${connector.name} didn't answer in a way SuperSuit can read. Is that address an MCP server?`);
      if (msg.error) throw new Error(`${connector.name}: ${str(msg.error.message) || "error"}`);
      return msg.result;
    }
    async function start() {
      if (ready) return;
      await post("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name, version } });
      await post("notifications/initialized", undefined, true).catch(() => {});
      ready = true;
    }
    return {
      async list() { await start(); const r = await post("tools/list", {}); return r && Array.isArray(r.tools) ? r.tools : []; },
      async call(tool, args) { await start(); return resultText(await post("tools/call", { name: tool, arguments: args && typeof args === "object" ? args : {} })); }
    };
  }

  /** What the page may know about a connector: never the header's value */
  const forPage = c => ({ id: c.id, name: c.name, url: c.url, headerName: c.headerName || "", hasKey: !!c.headerValue, signedIn: !!(c.oauth && c.oauth.access), on: c.on !== false, act: !!c.act });

  return { MAX_CONNECTORS, MAX_TOOLS, MAX_TEXT, slug, clean, toolName, offered, resultText, parseReply, client, forPage };
});
