// Shared (browser + Node): how to point an AI app at SuperSuit (#1442, #1445). One entry per app: where its
// settings are and the text to paste. Apps that connect by address get SuperSuit's /mcp; apps that start a program
// get the plugin's script. Pure: the Claude Code window shows these, and the tests check them.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.McpSetup = factory();
})(typeof self !== "undefined" ? self : this, function () {
  const str = v => (v == null ? "" : String(v));
  const json = v => JSON.stringify(v, null, 2);

  /** { url, token, script } → [{ id, app, where, text, note }] */
  function apps({ url, token, script } = {}) {
    const base = str(url).replace(/\/+$/, "") || "http://localhost:13641";
    const address = `${base}/mcp`;
    const tok = str(token) || "YOUR-LINK-TOKEN";
    const auth = { Authorization: `Bearer ${tok}` };
    const file = str(script) || "claude-code-plugin/supersuit-mcp.js";
    const program = { command: "node", args: [file], env: { SUPERSUIT_URL: base, SUPERSUIT_TOKEN: tok } };
    return [
      { id: "claude-code", app: "Claude Code", where: "In Claude Code, with the plugin (the token is found on this computer by itself):",
        text: "/plugin marketplace add swantech-stephen/SuperSuit\n/plugin install supersuit@supersuit",
        note: "Without the plugin, in a terminal:", more: `claude mcp add --transport http supersuit ${address} --header "Authorization: Bearer ${tok}"` },
      { id: "claude-desktop", app: "Claude Desktop", download: "/api/bridge/claude-desktop.mcpb",
        where: "Download the extension and double-click it (or drag it into Settings → Extensions). On this computer the token is found by itself. Or, by hand, in Settings → Developer → Edit Config (claude_desktop_config.json):",
        text: json({ mcpServers: { supersuit: program } }), note: "By hand it needs Node.js on this computer; restart Claude Desktop afterwards." },
      { id: "cursor", app: "Cursor", where: "~/.cursor/mcp.json (or .cursor/mcp.json in a project):",
        text: json({ mcpServers: { supersuit: { url: address, headers: auth } } }) },
      { id: "vscode", app: "VS Code", where: ".vscode/mcp.json, or run MCP: Add Server:",
        text: json({ servers: { supersuit: { type: "http", url: address, headers: auth } } }) },
      { id: "lm-studio", app: "LM Studio", where: "Program tab → Install → Edit mcp.json:",
        text: json({ mcpServers: { supersuit: { url: address, headers: auth } } }),
        note: "A small local model sees SuperSuit's main tools plus find_tools and call_tool for the rest." },
      { id: "gemini", app: "Gemini CLI", where: "~/.gemini/settings.json:",
        text: json({ mcpServers: { supersuit: { httpUrl: address, headers: auth } } }) },
      { id: "codex", app: "Codex", where: "~/.codex/config.toml:",
        text: `[mcp_servers.supersuit]\ncommand = "node"\nargs = [${JSON.stringify(file)}]\nenv = { SUPERSUIT_URL = ${JSON.stringify(base)}, SUPERSUIT_TOKEN = ${JSON.stringify(tok)} }` },
      { id: "other", app: "Another app", where: "Anything that speaks MCP. By address (streamable HTTP), with this header:",
        text: `${address}\nAuthorization: Bearer ${tok}`, note: "Or as a program it starts:", more: `SUPERSUIT_URL=${base} SUPERSUIT_TOKEN=${tok} node ${file}` }
    ];
  }

  return { apps };
});
