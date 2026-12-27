// Signing in to a connector that needs it (#1466): discovery, registration, PKCE, the code exchange, renewal and
// the refusals, against a stand-in service reached through an injected fetch (no network).
const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const Server = require("../modules/mcp-connectors-server");
const McpOAuth = require("../modules/mcp-oauth");

const memory = () => { const m = new Map(); return { m, get: async id => m.get(id) || [], set: async (id, list) => { m.set(id, JSON.parse(JSON.stringify(list))); } }; };
const reply = (status, body, headers = {}) => ({ ok: status >= 200 && status < 300, status, headers: { get: k => headers[k.toLowerCase()] || (typeof body === "object" ? "application/json" : "") }, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) });
const b64url = buf => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** A service at https://mail.example/mcp whose sign-in server is https://login.example */
function service(opts = {}) {
  const s = { seen: [], clients: [], codes: new Map(), tokens: new Set(), refreshes: new Set(), n: 0, life: opts.life === undefined ? 3600 : opts.life };
  s.grant = challenge => { const code = `code${++s.n}`; s.codes.set(code, challenge); return code; };
  const issue = () => { const access = `at${++s.n}`, refresh = `rt${s.n}`; s.tokens.add(access); s.refreshes.add(refresh); return { access_token: access, refresh_token: refresh, token_type: "Bearer", ...(s.life ? { expires_in: s.life } : {}) }; };
  s.fetch = async (url, init = {}) => {
    const u = new URL(url);
    s.seen.push(`${init.method || "GET"} ${u.origin}${u.pathname}`);
    if (u.href === "https://mail.example/mcp") {
      const auth = (init.headers || {}).Authorization || "";
      if (!s.tokens.has(auth.replace(/^Bearer /, ""))) return reply(401, {}, { "www-authenticate": 'Bearer resource_metadata="https://mail.example/.well-known/oauth-protected-resource/mcp"' });
      const msg = JSON.parse(init.body);
      if (msg.id === undefined) return reply(202, "");
      const result = msg.method === "initialize" ? { protocolVersion: "2025-06-18", capabilities: {} } : msg.method === "tools/list" ? { tools: [{ name: "search_mail", description: "Searches mail.", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } }] }
        : { content: [{ type: "text", text: `as ${auth}` }] };
      return reply(200, { jsonrpc: "2.0", id: msg.id, result });
    }
    if (u.href === "https://mail.example/.well-known/oauth-protected-resource/mcp") return reply(200, { resource: "https://mail.example/mcp", authorization_servers: [opts.issuer || "https://login.example"], scopes_supported: ["mail.read"] });
    if (u.href === "https://login.example/.well-known/oauth-authorization-server") return reply(200, { issuer: "https://login.example", authorization_endpoint: "https://login.example/authorize", token_endpoint: opts.tokenEndpoint || "https://login.example/token",
      ...(opts.noRegistration ? {} : { registration_endpoint: "https://login.example/register" }), code_challenge_methods_supported: opts.methods || ["S256"] });
    if (u.href === "https://login.example/register") { const body = JSON.parse(init.body); s.clients.push(body); return reply(201, { client_id: `client${s.clients.length}` }); }
    if (u.href === "https://login.example/token") {
      const f = new URLSearchParams(init.body);
      s.lastToken = Object.fromEntries(f);
      if (f.get("grant_type") === "authorization_code") {
        const challenge = s.codes.get(f.get("code"));
        s.codes.delete(f.get("code"));
        if (!challenge || b64url(crypto.createHash("sha256").update(f.get("code_verifier") || "").digest()) !== challenge) return reply(400, { error: "invalid_grant" });
        return reply(200, issue());
      }
      if (f.get("grant_type") === "refresh_token" && s.refreshes.has(f.get("refresh_token"))) { s.refreshes.delete(f.get("refresh_token")); return reply(200, issue()); }
      return reply(400, { error: "invalid_grant" });
    }
    return reply(404, "not found");
  };
  return s;
}

/** Starts a sign-in and plays the person approving at the service: returns the callback's query */
async function approve(srv, s, userId = 1, id = "mail") {
  const started = await srv.signInStart(userId, id, "http://localhost:3000");
  assert.equal(started.error, undefined, started.error);
  const u = new URL(started.url);
  return { started, u, state: u.searchParams.get("state"), code: s.grant(u.searchParams.get("code_challenge")) };
}

test("a connector that asks for a sign-in: found, registered, signed in with PKCE, and its tools are offered", async () => {
  const s = service(), store = memory();
  const srv = Server.create({ store, fetch: s.fetch });
  await srv.save(1, { name: "Mail", url: "https://mail.example/mcp" });
  const first = await srv.test(1, "mail");
  assert.deepEqual(first, { error: "Mail asks you to sign in.", signIn: true });
  assert.deepEqual((await srv.tools(1)).problems, [{ connector: "Mail", error: "Mail asks you to sign in.", signIn: true }]);

  const { u, state, code } = await approve(srv, s);
  assert.equal(`${u.origin}${u.pathname}`, "https://login.example/authorize");
  assert.deepEqual(Object.fromEntries(["response_type", "client_id", "redirect_uri", "code_challenge_method", "resource", "scope"].map(k => [k, u.searchParams.get(k)])),
    { response_type: "code", client_id: "client1", redirect_uri: "http://localhost:3000/api/connectors/oauth/callback", code_challenge_method: "S256", resource: "https://mail.example/mcp", scope: "mail.read" });
  assert.ok(state.length >= 24 && u.searchParams.get("code_challenge").length >= 43);
  assert.deepEqual(s.clients[0].redirect_uris, ["http://localhost:3000/api/connectors/oauth/callback"]);
  assert.equal(s.clients[0].token_endpoint_auth_method, "none");

  assert.deepEqual(await srv.signInFinish({ state, code }), { ok: true, name: "Mail" });
  assert.equal(s.lastToken.resource, "https://mail.example/mcp");
  assert.equal(s.lastToken.client_id, "client1");
  // the page is told it is signed in, and never the tokens
  const listed = await srv.list(1);
  assert.deepEqual(listed, [{ id: "mail", name: "Mail", url: "https://mail.example/mcp", headerName: "", hasKey: false, signedIn: true, on: true, act: false }]);
  assert.ok(!JSON.stringify(listed).includes(store.m.get(1)[0].oauth.access), "no token in what the page gets");
  assert.ok(store.m.get(1)[0].oauth.access && store.m.get(1)[0].oauth.refresh);
  assert.deepEqual((await srv.tools(1)).tools.map(t => t.name), ["mail__search_mail"]);
  assert.match((await srv.call(1, "mail__search_mail", {})).text, /^as Bearer at\d+$/);

  // the state worked once
  assert.match((await srv.signInFinish({ state, code })).error, /started too long ago, or already finished/);
  // saving the connector again (a switch) keeps the sign-in; a new address drops it
  await srv.save(1, { id: "mail", name: "Mail", url: "https://mail.example/mcp", act: true });
  assert.equal((await srv.list(1))[0].signedIn, true);
  await srv.save(1, { id: "mail", name: "Mail", url: "https://other.example/mcp" });
  assert.equal((await srv.list(1))[0].signedIn, false);
});

test("the sign-in renews itself: when it has run out, and when the service turns the token down", async () => {
  const s = service({ life: 600 }), store = memory();
  let clock = 1_000_000;
  const srv = Server.create({ store, fetch: s.fetch, now: () => clock });
  await srv.save(1, { name: "Mail", url: "https://mail.example/mcp" });
  const { state, code } = await approve(srv, s);
  await srv.signInFinish({ state, code });
  const first = store.m.get(1)[0].oauth.access;
  assert.equal(store.m.get(1)[0].oauth.expiresAt, clock + 600000);

  // ten minutes on: renewed before the call, with the refresh token, and the new one is kept
  clock += 601000;
  assert.match((await srv.call(1, "mail__search_mail", {})).text, /^as Bearer at/);
  const second = store.m.get(1)[0].oauth.access;
  assert.notEqual(second, first);
  assert.equal(s.lastToken.grant_type, "refresh_token");

  // the service forgets the token early: one renewal, then the call goes through
  s.tokens.delete(second);
  clock += 70000;   // past the kept tool list
  assert.match((await srv.call(1, "mail__search_mail", {})).text, /^as Bearer at/);
  assert.notEqual(store.m.get(1)[0].oauth.access, second);

  // the service forgets everything: the person is asked to sign in again, and told where
  s.tokens.clear(); s.refreshes.clear();
  clock += 70000;
  const out = await srv.call(1, "mail__search_mail", {});
  assert.match(out.error, /Mail needs you to sign in again\./);
  const again = await srv.test(1, "mail");
  assert.deepEqual(again, { error: "Mail needs you to sign in again.", signIn: true });

  // signing out forgets it
  assert.deepEqual(await srv.signOut(1, "mail"), { ok: true });
  assert.equal(store.m.get(1)[0].oauth, undefined);
});

test("refusals: a denied sign-in, a wrong code, a late return, a key in the way, no registration, no PKCE, a plain-http sign-in", async () => {
  const s = service(), store = memory();
  let clock = 5_000_000;
  const srv = Server.create({ store, fetch: s.fetch, now: () => clock });
  await srv.save(1, { name: "Mail", url: "https://mail.example/mcp" });

  let a = await approve(srv, s);
  assert.deepEqual(await srv.signInFinish({ state: a.state, error: "access_denied" }), { error: "Mail didn't sign you in (access_denied).", name: "Mail" });
  a = await approve(srv, s);
  assert.match((await srv.signInFinish({ state: a.state, code: "made-up" })).error, /didn't finish the sign-in \(invalid_grant\)/);
  a = await approve(srv, s);
  clock += 11 * 60 * 1000;
  assert.match((await srv.signInFinish({ state: a.state, code: a.code })).error, /started too long ago/);
  assert.equal((await srv.list(1))[0].signedIn, false);
  assert.match((await srv.signInFinish({ state: "", code: "x" })).error, /started too long ago/);
  // another person can't finish it, because the state names who started it: the tokens go to person 1 only
  a = await approve(srv, s);
  await srv.signInFinish({ state: a.state, code: a.code });
  assert.deepEqual(await srv.list(2), []);

  await srv.save(1, { name: "Keyed", url: "https://mail.example/mcp", headerName: "Authorization", headerValue: "Bearer k" });
  assert.match((await srv.signInStart(1, "keyed", "http://localhost:3000")).error, /uses a key/);
  assert.match((await srv.signInStart(1, "nope", "http://localhost:3000")).error, /No connector/);

  const closed = Server.create({ store: memory(), fetch: service({ noRegistration: true }).fetch });
  await closed.save(1, { name: "Mail", url: "https://mail.example/mcp" });
  assert.match((await closed.signInStart(1, "mail", "http://localhost:3000")).error, /needs an app registered with it by hand/);

  const weak = Server.create({ store: memory(), fetch: service({ methods: ["plain"] }).fetch });
  await weak.save(1, { name: "Mail", url: "https://mail.example/mcp" });
  assert.match((await weak.signInStart(1, "mail", "http://localhost:3000")).error, /PKCE/);

  const plain = Server.create({ store: memory(), fetch: service({ tokenEndpoint: "http://login.example/token" }).fetch });
  await plain.save(1, { name: "Mail", url: "https://mail.example/mcp" });
  assert.match((await plain.signInStart(1, "mail", "http://localhost:3000")).error, /isn't a secure \(https\) address/);

  // a service on the internet may not point the sign-in at this computer or network
  const inward = service({ issuer: "http://192.168.1.10" });
  const srv2 = Server.create({ store: memory(), fetch: inward.fetch });
  await srv2.save(1, { name: "Mail", url: "https://mail.example/mcp" });
  assert.match((await srv2.signInStart(1, "mail", "http://localhost:3000")).error, /doesn't say where to sign in/);
  assert.ok(!inward.seen.some(x => x.includes("192.168.1.10")), "nothing was asked of the inside address");
});

test("the small parts: the header's address, PKCE, and which addresses a sign-in may use", () => {
  assert.equal(McpOAuth.resourceMetadataOf('Bearer realm="x", resource_metadata="https://a.example/.well-known/oauth-protected-resource"'), "https://a.example/.well-known/oauth-protected-resource");
  assert.equal(McpOAuth.resourceMetadataOf("Bearer"), "");
  const { verifier, challenge } = McpOAuth.pkce();
  assert.equal(b64url(crypto.createHash("sha256").update(verifier).digest()), challenge);
  assert.match(verifier, /^[A-Za-z0-9_-]{43,128}$/);
  assert.equal(McpOAuth.allowed("https://login.example/token", "https://mail.example/mcp"), true);
  assert.equal(McpOAuth.allowed("http://login.example/token", "https://mail.example/mcp"), false);
  assert.equal(McpOAuth.allowed("http://localhost:9000/token", "https://mail.example/mcp"), false);
  assert.equal(McpOAuth.allowed("http://localhost:9000/token", "http://localhost:9000/mcp"), true);
  assert.equal(McpOAuth.allowed("javascript:alert(1)", "http://localhost:9000/mcp"), false);
});
