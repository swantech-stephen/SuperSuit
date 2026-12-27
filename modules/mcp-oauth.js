// Server-only: signing in to a connector that needs it (#1466). An MCP server that answers 401 names where to sign
// in; this walks the MCP authorization flow for it: find the sign-in server (RFC 9728, then RFC 8414 or OpenID
// discovery), register SuperSuit as a client when the server allows it (RFC 7591), send the person's browser to the
// service's own sign-in page with PKCE (S256), trade the code that comes back for tokens, and renew them. The
// person's password is typed at the service and never passes through SuperSuit. Uses Node's crypto; every request
// goes through the fetch it is given (the server's logged fetch), so offline mode and Privacy & network cover it.
"use strict";
const crypto = require("crypto");
const NetworkLog = require("./network-log");

const str = v => (v == null ? "" : String(v));
const b64url = buf => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const TIMEOUT_MS = 20000;

/** A verifier and its S256 challenge */
function pkce() {
  const verifier = b64url(crypto.randomBytes(48));
  return { verifier, challenge: b64url(crypto.createHash("sha256").update(verifier).digest()) };
}
const randomState = () => b64url(crypto.randomBytes(24));

/** resource_metadata="…" from a WWW-Authenticate header, or "" */
function resourceMetadataOf(header) {
  const m = str(header).match(/resource_metadata\s*=\s*"([^"]+)"/i) || str(header).match(/resource_metadata\s*=\s*([^\s,]+)/i);
  return m ? m[1] : "";
}

/**
 * An address the sign-in may use: https, or plain http only on this computer or network and only when the connector
 * itself is there (a service on the internet may not point SuperSuit at something on the person's network).
 */
function allowed(url, connectorUrl) {
  let u;
  try { u = new URL(str(url)); } catch { return false; }
  const local = NetworkLog.isLocalHost(u.hostname);
  const connectorLocal = NetworkLog.isLocalHost(NetworkLog.hostOf(connectorUrl));
  if (local) return connectorLocal && /^https?:$/.test(u.protocol);
  return u.protocol === "https:";
}

function make({ fetch }) {
  async function getJson(url, connector) {
    if (!allowed(url, connector.url)) return null;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(url, { headers: { Accept: "application/json" }, signal: ctl.signal });
      if (!res.ok) return null;
      const body = JSON.parse(await res.text());
      return body && typeof body === "object" ? body : null;
    } catch (err) {
      if (err && err.offline) throw err;
      return null;
    } finally { clearTimeout(timer); }
  }

  /** Where a well-known document for `url` may be: with the path after it, then at the root */
  function wellKnown(url, name) {
    const u = new URL(url);
    const path = u.pathname.replace(/\/+$/, "");
    const out = [];
    if (path) out.push(`${u.origin}/.well-known/${name}${path}`);
    out.push(`${u.origin}/.well-known/${name}`);
    return out;
  }

  /**
   * Finds where to sign in for a connector. wwwAuthenticate is the header its 401 carried, when there was one.
   * → { resource, issuer, authorizationEndpoint, tokenEndpoint, registrationEndpoint, scope } or { error }
   */
  async function discover(connector, wwwAuthenticate = "") {
    const named = resourceMetadataOf(wwwAuthenticate);
    let resource = null;
    for (const url of [named, ...wellKnown(connector.url, "oauth-protected-resource")].filter(Boolean)) {
      resource = await getJson(url, connector);
      if (resource) break;
    }
    // A server with no resource document may be its own sign-in server (the older layout)
    const issuers = resource && Array.isArray(resource.authorization_servers) && resource.authorization_servers.length ? resource.authorization_servers.map(str) : [new URL(connector.url).origin];
    let meta = null, issuer = "";
    for (const iss of issuers.slice(0, 3)) {
      if (!allowed(iss, connector.url)) continue;
      const tries = [...wellKnown(iss, "oauth-authorization-server"), ...wellKnown(iss, "openid-configuration"), `${iss.replace(/\/+$/, "")}/.well-known/openid-configuration`];
      for (const url of [...new Set(tries)]) {
        const m = await getJson(url, connector);
        if (m && m.authorization_endpoint && m.token_endpoint) { meta = m; issuer = iss; break; }
      }
      if (meta) break;
    }
    if (!meta) return { error: `${connector.name} asks for a sign-in, but doesn't say where to sign in in a way SuperSuit can read. If the service gave you a key, put it in the connector's key box.` };
    for (const key of ["authorization_endpoint", "token_endpoint", "registration_endpoint"]) {
      if (meta[key] && !allowed(meta[key], connector.url)) return { error: `${connector.name}'s sign-in address isn't a secure (https) address, so SuperSuit won't use it.` };
    }
    const methods = Array.isArray(meta.code_challenge_methods_supported) ? meta.code_challenge_methods_supported : null;
    if (methods && !methods.includes("S256")) return { error: `${connector.name}'s sign-in doesn't support the protection SuperSuit requires (PKCE).` };
    const scopes = resource && Array.isArray(resource.scopes_supported) ? resource.scopes_supported : null;
    return {
      resource: str(resource && resource.resource) || connector.url, issuer,
      authorizationEndpoint: str(meta.authorization_endpoint), tokenEndpoint: str(meta.token_endpoint), registrationEndpoint: str(meta.registration_endpoint),
      scope: scopes ? scopes.map(str).filter(s => /^[\x21\x23-\x5B\x5D-\x7E]+$/.test(s)).slice(0, 20).join(" ") : ""
    };
  }

  async function form(url, fields, connector) {
    if (!allowed(url, connector.url)) throw new Error(`${connector.name}'s sign-in address isn't a secure (https) address.`);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(url, { method: "POST", signal: ctl.signal, headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: new URLSearchParams(Object.entries(fields).filter(([, v]) => v !== "" && v != null)).toString() });
      let body = null;
      try { body = JSON.parse(await res.text()); } catch { /* not JSON */ }
      return { ok: res.ok, status: res.status, body: body && typeof body === "object" ? body : {} };
    } finally { clearTimeout(timer); }
  }

  /** Registers SuperSuit with the sign-in server → { clientId, clientSecret } or { error } */
  async function register(found, redirectUri, connector) {
    if (!found.registrationEndpoint) return { error: `${connector.name}'s sign-in needs an app registered with it by hand, which SuperSuit can't do yet. If the service gave you a key, put it in the connector's key box.` };
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(found.registrationEndpoint, { method: "POST", signal: ctl.signal, headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ client_name: "SuperSuit", redirect_uris: [redirectUri], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none", ...(found.scope ? { scope: found.scope } : {}) }) });
      const body = JSON.parse(await res.text());
      if (!res.ok || !body || !body.client_id) return { error: `${connector.name}'s sign-in wouldn't register SuperSuit (${res.status}).` };
      return { clientId: str(body.client_id), clientSecret: str(body.client_secret) };
    } catch (err) {
      if (err && err.offline) throw err;
      return { error: `Couldn't reach ${connector.name}'s sign-in to register SuperSuit.` };
    } finally { clearTimeout(timer); }
  }

  /** The address of the service's sign-in page */
  function authorizeUrl(found, { clientId, redirectUri, state, challenge }) {
    const u = new URL(found.authorizationEndpoint);
    const set = (k, v) => { if (v) u.searchParams.set(k, v); };
    set("response_type", "code"); set("client_id", clientId); set("redirect_uri", redirectUri); set("state", state);
    set("code_challenge", challenge); set("code_challenge_method", "S256"); set("resource", found.resource); set("scope", found.scope);
    return u.href;
  }

  /** A token reply → what is kept with the connector */
  function kept(body, now, before = {}) {
    const seconds = Number(body.expires_in);
    return { access: str(body.access_token), refresh: str(body.refresh_token) || str(before.refresh), expiresAt: seconds > 0 ? now + seconds * 1000 : 0 };
  }

  /** Trades the code the service sent back for tokens → { access, refresh, expiresAt } or { error } */
  async function exchange(found, { code, verifier, clientId, clientSecret, redirectUri }, connector, now = Date.now()) {
    const r = await form(found.tokenEndpoint, { grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: clientId, client_secret: clientSecret, code_verifier: verifier, resource: found.resource }, connector);
    if (!r.ok || !r.body.access_token) return { error: `${connector.name} didn't finish the sign-in (${str(r.body.error_description || r.body.error) || r.status}).` };
    if (r.body.token_type && !/^bearer$/i.test(str(r.body.token_type))) return { error: `${connector.name} gave a kind of sign-in SuperSuit can't use (${str(r.body.token_type).slice(0, 30)}).` };
    return kept(r.body, now);
  }

  /** Renews the sign-in with what was kept → { access, refresh, expiresAt } or { error, again: true } */
  async function renew(oauth, connector, now = Date.now()) {
    if (!oauth || !oauth.refresh) return { error: `${connector.name} needs you to sign in again.`, again: true };
    const r = await form(oauth.tokenEndpoint, { grant_type: "refresh_token", refresh_token: oauth.refresh, client_id: oauth.clientId, client_secret: oauth.clientSecret, resource: oauth.resource }, connector);
    if (!r.ok || !r.body.access_token) return { error: `${connector.name} needs you to sign in again.`, again: true };
    return kept(r.body, now, oauth);
  }

  return { discover, register, authorizeUrl, exchange, renew };
}

module.exports = { make, pkce, randomState, resourceMetadataOf, allowed };
