// The Claude Desktop extension file (.mcpb): a zip with a manifest and the plugin's own script.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const Ext = require("../modules/desktop-extension");

/** Reads a zip back by its central directory: { name: Buffer } */
function unzip(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(end >= 0, "end of central directory");
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const out = {};
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(at), 0x02014b50);
    const method = buf.readUInt16LE(at + 10), crc = buf.readUInt32LE(at + 16), size = buf.readUInt32LE(at + 20), full = buf.readUInt32LE(at + 24);
    const nameLen = buf.readUInt16LE(at + 28), extra = buf.readUInt16LE(at + 30), comment = buf.readUInt16LE(at + 32), local = buf.readUInt32LE(at + 42);
    const name = buf.slice(at + 46, at + 46 + nameLen).toString("utf8");
    assert.equal(buf.readUInt32LE(local), 0x04034b50);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const body = buf.slice(start, start + size);
    const data = method === 8 ? zlib.inflateRawSync(body) : body;
    assert.equal(data.length, full, name);
    assert.equal(Ext.crc32(data), crc, `${name} checksum`);
    out[name] = data;
    at += 46 + nameLen + extra + comment;
  }
  return out;
}

test("the manifest names the script, asks for the address and token, and marks the token sensitive", () => {
  const m = Ext.manifest({ version: "1.2.3", url: "http://localhost:9999" });
  for (const k of ["name", "version", "description", "author", "server"]) assert.ok(m[k], k);
  assert.equal(m.manifest_version, "0.2");
  assert.equal(m.version, "1.2.3");
  assert.deepEqual(m.server, { type: "node", entry_point: "server/supersuit-mcp.js",
    mcp_config: { command: "node", args: ["${__dirname}/server/supersuit-mcp.js"], env: { SUPERSUIT_URL: "${user_config.url}", SUPERSUIT_TOKEN: "${user_config.token}" } } });
  assert.equal(m.user_config.url.default, "http://localhost:9999");
  assert.equal(m.user_config.token.sensitive, true);
  assert.equal(m.user_config.token.required, false, "on SuperSuit's own computer the saved token is used");
  for (const c of Object.values(m.user_config)) for (const k of ["type", "title", "description"]) assert.ok(c[k], k);
});

test("the file is a zip holding the manifest, the plugin's script unchanged, and the icon", () => {
  const files = unzip(Ext.build({ version: "1.2.3" }));
  assert.deepEqual(Object.keys(files), ["manifest.json", "server/supersuit-mcp.js", "icon.png"]);
  assert.deepEqual(JSON.parse(files["manifest.json"]), Ext.manifest({ version: "1.2.3" }));
  assert.ok(files["server/supersuit-mcp.js"].equals(fs.readFileSync(path.join(__dirname, "..", "claude-code-plugin", "supersuit-mcp.js"))));
  assert.equal(files["icon.png"].slice(1, 4).toString(), "PNG");
  assert.ok(Ext.build({ version: "1.2.3" }).equals(Ext.build({ version: "1.2.3" })), "the same files give the same zip");
});

test("the zip writer: stored and deflated entries read back, with the standard checksum", () => {
  assert.equal(Ext.crc32(Buffer.from("123456789")), 0xcbf43926);
  const files = unzip(Ext.zip([{ name: "a.txt", data: Buffer.from("x") }, { name: "dir/b.txt", data: Buffer.from("hello ".repeat(500)) }, { name: "ñ.txt", data: Buffer.alloc(0) }]));
  assert.equal(files["a.txt"].toString(), "x");
  assert.equal(files["dir/b.txt"].length, 3000);
  assert.equal(files["ñ.txt"].length, 0);
});

test("the script treats an unfilled placeholder from the app as no value", () => {
  const { spawnSync } = require("child_process");
  const run = env => JSON.parse(spawnSync(process.execPath, ["-e", "console.log(JSON.stringify(require('./claude-code-plugin/supersuit-mcp.js').settings()))"], { cwd: path.join(__dirname, ".."), env: { PATH: process.env.PATH, HOME: "/nonexistent", ...env } }).stdout);
  assert.deepEqual(run({ SUPERSUIT_URL: "${user_config.url}", SUPERSUIT_TOKEN: "${user_config.token}" }), { url: "http://localhost:13641", token: "" });
  assert.deepEqual(run({ SUPERSUIT_URL: "http://10.0.0.5:13641/", SUPERSUIT_TOKEN: "tok" }), { url: "http://10.0.0.5:13641", token: "tok" });
});
