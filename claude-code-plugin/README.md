# SuperSuit for Claude Code

Work on the case open in [SuperSuit](../README.md) from [Claude Code](https://claude.com/claude-code). Claude Code gets the same tools as SuperSuit's own assistant, and uses them on the case open in your browser: it reads the documents, finds discovery responses, checks facts against the filings, drafts, and more.

## Set up

1. Start SuperSuit and sign in.
2. Add the plugin in Claude Code:

   ```
   /plugin marketplace add swantech-stephen/SuperSuit
   /plugin install supersuit@supersuit
   ```

   To get a newer version of the plugin later (new commands, tools the script offers), run `/plugin marketplace update supersuit` and restart Claude Code. The tools themselves come from the SuperSuit you have running, so updating SuperSuit is enough for those.

3. In SuperSuit, open **Settings → Claude Code** in the top bar:
   - press **Make a link token** (on the same computer it's saved to `~/.supersuit/claude-code.json`, where the plugin finds it);
   - tick **Connect Claude Code**;
   - tick **Let Claude Code change the case** if you want it to make changes, not just read;
   - tick **Let it add and save files on this computer** if you want to say "add ~/Documents/lease.pdf to the case" (or a whole folder).
4. Restart Claude Code (or run `/mcp`) and ask about your case.

If SuperSuit runs on another computer, or on a port other than 13641, set `SUPERSUIT_URL` and `SUPERSUIT_TOKEN` before starting Claude Code.

## Other AI apps (Cursor, Claude Desktop, VS Code, LM Studio, Gemini CLI, Codex)

Any app that speaks MCP can use the same link. **Settings → Claude Code → Another AI app** in SuperSuit shows the exact text to paste for each app, with your address and token filled in.

- **Claude Desktop, with a double-click.** In that window pick Claude Desktop and press **Download the extension**, then double-click `supersuit.mcpb` (or drag it into Claude Desktop's Settings → Extensions). On the computer SuperSuit runs on, the token is found by itself.
- **A link of its own for one app.** In the same window, **A link of its own for one app** makes a token for just that app, with its name shown beside what it does. Tick **Read only** and that app can never change the case, whatever the switches say. Removing it leaves your other apps connected.
- **By address.** SuperSuit itself answers MCP at `http://localhost:13641/mcp` (streamable HTTP). Give the app that address and the header `Authorization: Bearer <your link token>`. Nothing to install.
- **As a program the app starts.** `node /path/to/claude-code-plugin/supersuit-mcp.js`, with `SUPERSUIT_URL` and `SUPERSUIT_TOKEN` set (or the token file SuperSuit saved on this computer).

Either way the same two switches in SuperSuit decide what the app may do: nothing with the link off, reading with it on, changes only with **Let Claude Code change the case**.

The script works with any MCP host. With changes allowed SuperSuit offers several hundred tools, which is more than a host that loads every tool into the conversation can hold. Claude Code loads tools as it needs them, so it gets them all. Other hosts get SuperSuit's main tools plus `find_tools` (describe what you want to do) and `call_tool` (run what it found). Set `SUPERSUIT_TOOLS=all` or `SUPERSUIT_TOOLS=short` to choose yourself.

## Adding files

The same switch gives `save_file`: "save the motion draft to ~/Documents" writes a draft (a web page Word opens, or plain text), the calendar (.ics) or the chronology (.csv) into a folder you name. It never replaces a file, and nothing in the case changes.

With **Let it add and save files on this computer** on, the `add_file` tool takes a file's path, several, or a folder (the documents directly in it, up to 20 at a time), and hands each to SuperSuit's own upload: pages are read, the original is kept, and the document gets its label. It reads only the kinds of file the upload reads (PDF, images, Word and text, emails, recordings), up to 14 MB each, never hidden files or folders, and a file already in the case isn't added twice. An app that connects by address gets the tool only when it is on the same computer as SuperSuit.

## Commands

- `/supersuit:status`: which case is open and whether Claude Code may change it
- `/supersuit:check-facts [focus]`: check the chronology and discovery against the filed documents, with pages
- `/supersuit:find-responses [which]`: find the other side's responses to our requests (left as suggestions in SuperSuit)
- `/supersuit:next-steps`: what to do next, most pressing first
- `/supersuit:fill-in [window]`: suggestions for the boxes of the window you have open, each with the page it came from; you press Use on the ones you want

SuperSuit's own skills (the buttons in its chat: Check deadlines, What's next?, Compare two versions and the rest) are offered as prompts too, so they show up as slash commands in Claude Code (`/mcp__supersuit__whats-next`) and as prompt choices in other apps. Only the ones this matter can use are listed: a pack of tools that is off, or a skill that changes the case while the link is read-only, is left out.

Type `@` in Claude Code to attach a case document (or one page of it) by name; it is read from the open case.

You can also just ask in your own words; the plugin's skill tells Claude Code how to work a case.

## How it works

```
Claude Code ──MCP (stdio)──▶ supersuit-mcp.js ──HTTP + link token──▶ SuperSuit server ◀──long poll── your SuperSuit tab
another app ──MCP (HTTP) + link token──────────────────────────────▶ /mcp on the same server (runs the same script)
```

- The tab runs every call with SuperSuit's own tool functions, so the case is never changed behind its back.
- Each change Claude Code makes is its own History entry: **Undo** takes it back.
- With the link off, or the tab closed, Claude Code can't reach the case.
- The token is a random string; the server stores only its hash. Making a new one stops the old one.

`supersuit-mcp.js` has no dependencies; it needs Node 18 or newer.
