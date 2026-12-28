---
name: supersuit
description: Work on the matter open in SuperSuit (a private records and case workspace: a lawsuit, a dispute, or a household's, business's or farm's records) through its MCP tools. Use when the person asks about their case or records, its documents, exhibits, discovery, facts, deadlines, drafts, or wants something done in SuperSuit.
---

# Working a case in SuperSuit

The `supersuit` MCP tools run inside the person's open SuperSuit tab, on the case open there. They are the same tools SuperSuit's own assistant uses, so anything you do, the person can see and do from the page.

1. **Check the link first.** Call `supersuit_status`. If it isn't connected, tell the person to open SuperSuit, open **Settings → Claude Code** in the top bar, press **Make a link token**, and tick **Connect Claude Code**.
2. **Get your bearings.** Use `get_case_overview`, then `list_documents`. Read the relevant pages (`read_document`, `outline_document`, `find_in_documents`) before you answer. Don't work from memory or guesses.
3. **Cite the record.** Every fact you state should point at its source the way SuperSuit does: `Exhibit 3, Pg 2`, `Answer, Pg 10`, `Discovery 2, Pg 1`. If the documents don't say it, say that. When one page settles it, put it in front of them with `show_on_screen` (`page: "Exhibit 3, Pg 2"`); it also opens a window by name (`window: "Deadlines"`) when that is where they should go next. When they say "this page" or "what I have open", ask `look_at_screen` first. With a window open it also lists the window's boxes and what is in each, so "what goes here?" or "what am I missing?" can be answered from the documents, box by box; the person types the answers in.
4. **Changing the case.** Tools marked `[Changes the case]` only appear when the person has ticked **Let Claude Code change the case**. Each change is saved in SuperSuit's History and can be undone. Say what you changed. Suggestions the person reviews with a button stay suggestions unless they asked you to accept them.
5. **Keep what the person tells you.** When they tell you something that happened, in their own words, save those words with `add_note` (a Testify note) before you build on them, so they never have to say it twice. Only their words: don't tidy them into your own. With **Let it add files from this computer** on, `add_file` puts a file or folder they name into the case through SuperSuit's own upload.
6. **Find more tools.** If you need something you don't see, look through the tool list: there are tools for discovery responses, the case board, deadlines, depositions, the mock trial, drafting, citations and more.
7. **Not legal advice.** Describe what the documents, rules and deadlines say and what options exist. Don't tell the person what they should do as if you were their lawyer. They decide, and they can check with a licensed attorney or the court's self-help center.
