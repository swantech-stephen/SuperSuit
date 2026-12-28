// Server-only: SuperSuit as a Claude Desktop extension (#1453). An .mcpb file is a zip with a manifest and the
// server to run; Claude Desktop installs it with a double-click and asks for the settings the manifest names. This
// makes that file from the plugin's own script, so there is still one copy of the tools. Plain CommonJS, Node only.
"use strict";
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const SCRIPT = path.join(__dirname, "..", "claude-code-plugin", "supersuit-mcp.js");
const ICON = path.join(__dirname, "..", "icons", "icon-512.png");

/** The manifest Claude Desktop reads (MCPB manifest 0.2). url: where this SuperSuit answers. */
function manifest({ version = "1.0.0", url = "http://localhost:13641" } = {}) {
  return {
    manifest_version: "0.2",
    name: "supersuit",
    display_name: "SuperSuit",
    version,
    description: "Work on the matter open in SuperSuit: read its documents, check facts against them, track deadlines and draft, with SuperSuit's own tools.",
    long_description: "SuperSuit is a private records and case workspace that runs on your own computer. This extension lets Claude use SuperSuit's tools on the matter open in your SuperSuit window. In SuperSuit, open Settings → Claude Code, press Make a link token and tick Connect Claude Code. Claude can only read until you tick Let Claude Code change the case; each change is saved in SuperSuit's History.",
    author: { name: "SuperSuit" },
    homepage: "https://github.com/swantech-stephen/SuperSuit",
    documentation: "https://github.com/swantech-stephen/SuperSuit/blob/main/claude-code-plugin/README.md",
    icon: "icon.png",
    server: {
      type: "node",
      entry_point: "server/supersuit-mcp.js",
      mcp_config: {
        command: "node",
        args: ["${__dirname}/server/supersuit-mcp.js"],
        env: { SUPERSUIT_URL: "${user_config.url}", SUPERSUIT_TOKEN: "${user_config.token}" }
      }
    },
    user_config: {
      url: { type: "string", title: "SuperSuit's address", description: "Where SuperSuit is running. Leave it as it is unless you changed the port or it runs on another computer.", default: url, required: false },
      token: { type: "string", title: "Link token", description: "From SuperSuit: Settings → Claude Code → Make a link token. Leave empty on the computer SuperSuit runs on: the token it saved there is used.", sensitive: true, required: false }
    },
    keywords: ["legal", "records", "documents", "case", "deadlines"],
    license: "MIT",
    compatibility: { platforms: ["darwin", "win32", "linux"], runtimes: { node: ">=18.0.0" } }
  };
}

// --- A zip with nothing but stored and deflated files (no folders' own entries, no zip64) --------------------------
const u16 = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

/** [{ name, data: Buffer }] → the zip file's bytes. Dates are fixed, so the same files give the same zip. */
function zip(files) {
  const parts = [];
  const central = [];
  let at = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, "utf8");
    const raw = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data);
    const packed = zlib.deflateRawSync(raw, { level: 9 });
    const use = packed.length < raw.length;
    const body = use ? packed : raw;
    const head = [u16(20), u16(0x0800), u16(use ? 8 : 0), u16(0), u16(0x21), u32(crc32(raw)), u32(body.length), u32(raw.length), u16(name.length), u16(0)];
    const local = Buffer.concat([u32(0x04034b50), ...head, name, body]);
    central.push(Buffer.concat([u32(0x02014b50), u16(20), ...head, u16(0), u16(0), u16(0), u32(0), u32(at), name]));
    parts.push(local);
    at += local.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.concat([u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length), u32(dir.length), u32(at), u16(0)]);
  return Buffer.concat([...parts, dir, end]);
}

/** The .mcpb file for this SuperSuit */
function build(opts = {}) {
  const files = [
    { name: "manifest.json", data: Buffer.from(`${JSON.stringify(manifest(opts), null, 2)}\n`) },
    { name: "server/supersuit-mcp.js", data: fs.readFileSync(SCRIPT) }
  ];
  if (fs.existsSync(ICON)) files.push({ name: "icon.png", data: fs.readFileSync(ICON) });
  return zip(files);
}

module.exports = { manifest, zip, crc32, build };
