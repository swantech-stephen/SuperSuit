// Server-only: connectors (#1450). Keeps each person's connectors (the header's value encrypted, like their AI
// keys), asks each one for its tools, and makes the calls. Every request goes through the server's logged fetch, so
// it shows in Privacy & network and offline mode blocks a connector outside this computer and network.
"use strict";
const McpConnectors = require("./mcp-connectors");
const NetworkLog = require("./network-log");
const McpOAuth = require("./mcp-oauth");

const TOOLS_MS = 60000;   // how long a connector's tool list is kept
const SIGN_IN_MS = 10 * 60 * 1000;   // how long a started sign-in may take
const MAX_PENDING = 50;
const htmlEsc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/**
 * store: { get(userId) → [connector], set(userId, list) } (async)
 * mayUseLocal(req): may this request add a connector on this computer or network (from this computer, or an admin)
 */
function create({ store, fetch = (...a) => globalThis.fetch(...a), now = () => Date.now() }) {
  const cache = new Map();   // `${userId}:${id}` → { at, tools }
  const forget = userId => { for (const k of cache.keys()) if (k.startsWith(`${userId}:`)) cache.delete(k); };
  const clientFor = c => McpConnectors.client(c, { fetch });
  const oauth = McpOAuth.make({ fetch });
  const pending = new Map();   // state → a sign-in that was started and hasn't come back yet

  /** Keeps a change to one connector (its sign-in) */
  async function patch(userId, id, change) {
    const all = (await store.get(userId)) || [];
    const next = all.map(c => (c.id === id ? change(c) : c));
    await store.set(userId, next);
    cache.delete(`${userId}:${id}`);
    return next.find(c => c.id === id);
  }
  const signInAgain = c => { const err = new Error(`${c.name} needs you to sign in again.`); err.needsSignIn = true; return err; };

  /**
   * Runs `work(connector)` with the connector's sign-in fresh: renewed first when it has run out, and once more if
   * the service turns the token down. Throws an error marked needsSignIn when only the person can fix it.
   */
  async function signedIn(userId, c, work) {
    // as it is kept now: a renewal a moment ago (listing the tools before a call) has already replaced the token
    let cur = c.oauth ? ((await store.get(userId)) || []).find(x => x.id === c.id) || c : c;
    const renewed = async () => {
      const r = await oauth.renew(cur.oauth, cur, now());
      if (r.error) throw signInAgain(cur);
      cur = await patch(userId, cur.id, x => ({ ...x, oauth: { ...x.oauth, ...r } }));
    };
    if (cur.oauth && cur.oauth.access && cur.oauth.expiresAt && cur.oauth.expiresAt - 60000 < now()) await renewed();
    try { return await work(cur); }
    catch (err) {
      if (!(err && err.needsSignIn && cur.oauth && cur.oauth.refresh)) throw err;
      await renewed();
      return work(cur);
    }
  }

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
    // the sign-in stays with the connector while its address does
    if (old && old.oauth && old.url === r.connector.url) r.connector.oauth = old.oauth;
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
    const tools = await signedIn(userId, c, cur => clientFor(cur).list());
    cache.set(key, { at: now(), tools });
    return tools;
  }

  /** Every tool the person's connectors offer now, and which connectors couldn't be reached */
  async function tools(userId) {
    const out = [];
    const problems = [];
    for (const c of ((await store.get(userId)) || []).filter(x => x.on !== false)) {
      try { out.push(...McpConnectors.offered(c, await toolsOf(userId, c))); }
      catch (err) { problems.push({ connector: c.name, error: err.message || String(err), ...(err && err.needsSignIn ? { signIn: true } : {}) }); }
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
    } catch (err) { return { error: err.message || String(err), ...(err && err.needsSignIn ? { signIn: true } : {}) }; }
  }

  /**
   * Starts a sign-in for a connector that asked for one (#1466): finds where, registers SuperSuit there if needed,
   * and returns the address of the service's own sign-in page. origin is this SuperSuit as the person's browser
   * reaches it, where the service sends them back.
   */
  async function signInStart(userId, id, origin) {
    const c = ((await store.get(userId)) || []).find(x => x.id === String(id));
    if (!c) return { error: "No connector with that name." };
    if (c.headerName && c.headerValue) return { error: `${c.name} uses a key. Take the key out first to sign in instead.` };
    let asked = "";
    try { await clientFor({ ...c, oauth: null }).list(); return { error: `${c.name} doesn't ask for a sign-in.` }; }
    catch (err) {
      if (err && err.offline) return { error: err.message };
      if (!(err && err.needsSignIn)) return { error: err.message || String(err) };
      asked = err.wwwAuthenticate || "";
    }
    let found;
    try { found = await oauth.discover(c, asked); } catch (err) { return { error: err.message || String(err) }; }
    if (found.error) return { error: found.error };
    const redirectUri = `${String(origin).replace(/\/+$/, "")}/api/connectors/oauth/callback`;
    // registered before with this sign-in server from this address: the same client is used again
    let client = c.oauth && c.oauth.clientId && c.oauth.issuer === found.issuer && c.oauth.redirectUri === redirectUri ? { clientId: c.oauth.clientId, clientSecret: c.oauth.clientSecret || "" } : null;
    if (!client) {
      try { client = await oauth.register(found, redirectUri, c); } catch (err) { return { error: err.message || String(err) }; }
      if (client.error) return { error: client.error };
    }
    for (const [k, p] of pending) if (now() - p.at > SIGN_IN_MS) pending.delete(k);
    if (pending.size >= MAX_PENDING) pending.delete(pending.keys().next().value);
    const { verifier, challenge } = McpOAuth.pkce();
    const state = McpOAuth.randomState();
    pending.set(state, { userId, id: c.id, verifier, found, client, redirectUri, at: now() });
    return { url: oauth.authorizeUrl(found, { clientId: client.clientId, redirectUri, state, challenge }) };
  }

  /** The service sent the person back: trades the code for the sign-in and keeps it. A state works once. */
  async function signInFinish({ state, code, error }) {
    const p = pending.get(String(state || ""));
    pending.delete(String(state || ""));
    if (!p || now() - p.at > SIGN_IN_MS) return { error: "This sign-in was started too long ago, or already finished. Press Sign in again in SuperSuit." };
    const c = ((await store.get(p.userId)) || []).find(x => x.id === p.id);
    if (!c) return { error: "That connector was removed while you were signing in." };
    if (error || !code) return { error: `${c.name} didn't sign you in${error ? ` (${String(error).slice(0, 80)})` : ""}.`, name: c.name };
    let got;
    try { got = await oauth.exchange(p.found, { code: String(code), verifier: p.verifier, clientId: p.client.clientId, clientSecret: p.client.clientSecret, redirectUri: p.redirectUri }, c, now()); }
    catch (err) { return { error: err.message || String(err), name: c.name }; }
    if (got.error) return { error: got.error, name: c.name };
    await patch(p.userId, c.id, x => ({ ...x, oauth: { issuer: p.found.issuer, resource: p.found.resource, tokenEndpoint: p.found.tokenEndpoint, clientId: p.client.clientId, clientSecret: p.client.clientSecret || "", redirectUri: p.redirectUri, ...got } }));
    return { ok: true, name: c.name };
  }

  /** Forgets a connector's sign-in */
  async function signOut(userId, id) {
    const c = ((await store.get(userId)) || []).find(x => x.id === String(id));
    if (!c) return { error: "No connector with that name." };
    await patch(userId, c.id, x => { const { oauth: gone, ...rest } = x; return rest; });
    return { ok: true };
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
      try { return { ...(await signedIn(userId, c, cur => clientFor(cur).call(hit.tool, args))), connector: c.name, tool: hit.tool }; }
      catch (err) { return { error: err && err.needsSignIn ? `${err.message} Open Settings → Connectors and press Sign in.` : err.message || String(err), connector: c.name }; }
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
    // Signing in (#1466). The callback is where the service sends the person's browser back: it carries no SuperSuit
    // sign-in of its own, only the single-use state that the start made for this person.
    app.post("/api/connectors/oauth/start", requireAuth, json, async (req, res) => res.json(await signInStart(uid(req), req.body && req.body.id, `${req.protocol}://${req.get("host")}`)));
    app.post("/api/connectors/oauth/forget", requireAuth, json, async (req, res) => res.json(await signOut(uid(req), req.body && req.body.id)));
    app.get("/api/connectors/oauth/callback", async (req, res) => {
      const r = await signInFinish({ state: req.query.state, code: req.query.code, error: req.query.error_description || req.query.error });
      const line = r.ok ? `Signed in to ${htmlEsc(r.name)}.` : htmlEsc(r.error);
      res.status(r.ok ? 200 : 400).set({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'" })
        .send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>SuperSuit</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:32em;margin:15vh auto;padding:0 1em;color:#1a2433}h1{font-size:1.3em}</style></head><body><h1>${line}</h1><p>${r.ok ? "You can close this tab and go back to SuperSuit. Its tools are there now." : "Close this tab and go back to SuperSuit → Settings → Connectors."}</p></body></html>`);
    });
    app.post("/api/connectors/call", requireAuth, json, async (req, res) => res.json(await call(uid(req), String(req.body && req.body.name || ""), req.body && req.body.arguments)));
  }

  return { list, save, remove, tools, test, call, signInStart, signInFinish, signOut, mount };
}

module.exports = { create };
