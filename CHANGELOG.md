# Changelog

What changed in each release, in the words of someone using it. The newest release is first.

A new entry starts from `npm run changelog`, which lists what was merged since the last release; rewrite that list by what a user would notice, under **New**, **Changed** and **Fixed**. When a `v*` tag is pushed, the entry for that version becomes the release's notes.

## Unreleased

### New
- **HUD (heads-up display).** A slim strip along the bottom of the workspace that stays put while you work: whether you are on the clock and the hours today and this week, the next date ahead, what is waiting on you, notes today and the documents. Each reading opens its window. Jot a note (kept in Testify) or punch the clock without opening anything. **Pop out** puts it in a small window that stays on top of your other programs (Chrome and Edge). The **HUD** button or Alt+H turns it on; the agent reads the same thing with `heads_up`.
- **See what an assistant's call changed, and watch it work.** In the Claude Code window's Recent calls, press a call to see what it asked for, what came back, the pages it named, and each thing it changed with the value before and after; **Show** goes to that fact, request or document. **Watch in its own window** opens an agent view that shows each call as it happens, for a second screen. The assistant can also leave a short note saying what it is doing and why. Nothing leaves the computer.
- **Today, at the top of your records.** A household, business or farm matter opens with two things you do every day and no window to open: **Jot it down** (what happened, who said what, what you paid; it is saved as a Testify note with the time) and **Hours** (Clock in, Break, Clock out, with today's and this week's hours; the same log as the Work hours clock and its phone app). You can say what the work is when you clock in. Under them, **this week** a day to a cell, with the hours worked and the notes written; press a day for its notes.
- **The assistant can fix a document's description and the case details.** *Describe this document* sets the short description (and the longer summary) of an exhibit, a discovery document or the answer; a description you wrote yourself is kept unless you ask for it to be replaced. *Set the case details* fills in the judge, case number, who to serve and your contact details from a filing or from what you tell it.

### Changed
- **The demo opens on an ordinary year of records.** A visitor's first screen is Old MacDonald's farm (receipts, a lease, a policy, the truck, the stand) with Today on top, where it was a lawsuit. The fairy-tale lawsuits are one pick away in the banner, and a link that names one still opens it. The farm's sample has the last three days of hours worked, so its week shows something.
- **The tour of a records matter is about records.** It walks through Documents, Today, Your records, the chronology, the search box, Situations, the phone apps and the chat. It used to describe the complaint, discovery and the case board, which that matter doesn't show. A lawsuit keeps its own tour.
- **A new matter starts as plain records.** It used to open as a lawsuit, with a plaintiff, discovery and motions on screen before you had added a paper. Now it opens as Personal records; Business, Farm and **A lawsuit or court case** are one press away under "What are you keeping here?", and the court's tools appear when you pick the lawsuit. The kind you pick is what your next new matter starts as. Matters you already have are unchanged.
- **The Case board button is with the court tools.** A records matter's toolbar no longer shows it; it is still in the search box.
- **On a phone, the matter shows on the first screen.** The top bar and toolbar took most of a phone's screen before anything of yours appeared. The toolbar now keeps what is used every day (New document, the menus, Testify, Waiting on you, the search box) and folds the rest (Undo, save, share, File, Demos, the case board, the tour) under **More**; the status chips sit in one row that scrolls sideways. A wider screen is unchanged.
- **The front page and the README point at the download.** With 1.2.0 published, "Download the app" goes straight to the newest installers.

### Fixed
- **"Does not recall" is not an admission.** A response to a request for admission that neither admits nor denies stays Pending, where it was marked Admitted.
- **Guided start on a records matter** offers the farm's sample records, where it offered a sample lawsuit, and points at the Matter menu.
- **A household, business or farm matter's chat and search say "your records".** The chat's hint and its "The agent changed the case" line, the search box, the command list, People and the privacy window still said "the case" there.
- **The description you typed is the document's title in the assistant's list.** The list read an old field name, so your own description was skipped and a stray line of capitals read off a photo became the title.
- **Looking at an exhibit again describes that exhibit.** The request named "Magistrate Court" whatever the court, sent the other exhibits' full summaries along (the model sometimes described one of those instead), and treated text read off a photograph as the page's content.

## 1.2.0

SuperSuit works with the AI app you already use: Claude Code, Claude Desktop or any app that connects by address can read the matter, use SuperSuit's own tools and show its work on your screen, with an Undo beside each change. Numbers can be pinned to the page they came from, documents show as a list, a grid or pages, tools you don't need stay out of the way in packs, and SuperSuit updates in place without signing you out.

### New
- **`/supersuit:fill-in` in Claude Code.** With a window open in SuperSuit, the plugin's new command has Claude read the window's boxes, find what your documents and notes say, and offer each value at the top of the window with the page it came from. You press Use on the ones you want; nothing is typed for you.
- **Say it once.** What you type in a labelled box of one window (the employer, the landlord, a claim number) is remembered with the matter and offered when another window asks for the same thing: *Employer: Harbor Freight Lines LLC, as in Unpaid wages*. One press fills it; nothing is filled in by itself. No AI and no network. Dates, amounts, lists, long text, passwords and settings windows are never remembered, nor labels that mean something different in every window (Name, To, Notes). **What's remembered** (in the suggestions, or Ctrl+K) lists what is kept, with Forget beside each and a switch to turn the offers off.
- **Suggestions for a window's boxes**. With a window open, the assistant (or Claude, through the plugin) can suggest what goes in each box from your documents. The suggestions wait at the top of the window, each with the page it came from; nothing is typed until you press **Use**, which also pins that page as the amount's source. In the skills list: *Help me fill in this window*.
- **Help filling a window in.** `look_at_screen` now also gives the boxes of the window you have open: each one's label, what is typed in it or that it is empty, a list's choices, and the page an amount is pinned to. Ask Claude "what am I missing here?" with a window open. Passwords and keys are never listed.
- **For maintainers: `npm run dogfood`.** Starts SuperSuit on a throwaway folder with a demo matter open and the Claude Code link on, and calls tools through the plugin's real script (`npm run dogfood -- call whats_next`). Using the tools by hand this way found six bugs in one sitting.
- **Time limits to file** shows the dates a claim's own words give ("On April 6, 2026, Defendant…") when the date it arose hasn't been entered; press one to use it. The assistant's tool lists them too, as somewhere to start. Nothing is set until you say.
- The save chip no longer warns when the matter has a current backup in the backups folder: it reads **Saved in this browser · backed up to a folder**.
- **More rows can be pinned to their page**: each charge on a medical bill, each bounced payment after an account freeze, and each lost or damaged shipment now has its own **Pin its page** chip, like bag items and payments.
- **In how many places is this matter kept?**: the save chip's window now adds it up: this browser, the cloud copy and the backups folder, each marked current, behind or not set up, with the button that fixes it. A matter that is only in this browser says so plainly.
- **Pin a row to its page**: in a list inside a window (bag items, losses after a crash, payments), each row's amount has its own **Pin its page** chip. The pin follows the row, shows in a draft made from the window, and goes when the row is removed. Pins also survive a window or box being reworded in a later version.
- **Show it on the screen**: the assistant, or Claude connected through the plugin, can open the page it is citing, a window by name (as Ctrl+K does) or a tab, so you look at it instead of hunting for it. It can also see which page and window you have open and what you selected (`look_at_screen`), so "what does this page say?" works. It changes nothing, and can't open what replaces or sends the matter (demos, another case, import, export, undo).

- **Go back a version.** After an update, the version tag's window offers **Go back a version**: SuperSuit returns to the version from before the last update, restarts if it has to and reloads, for when an update breaks something. Your matters aren't touched and nothing is deleted; **Update now** brings the newest back. When an update is refused because files were changed on the computer, it now names them. The restart without signing in again is now also tested on Windows.

- **Backups to a folder, by themselves.** File → **Backups to a folder**: pick a folder on this computer, every day or every week, and how many to keep. While SuperSuit is open it writes the same full backup as the File menu's button (the case and its original files) when one is due, and removes that matter's oldest beyond the number kept. Nothing is sent anywhere. The menu line says when the last one was; any copy of SuperSuit opens one with **Open a backup**. The assistant and a linked AI app can ask, and make one now (`case_backups`).
- **After an update, what changed.** When the page opens on newer code than last time, one line at the bottom says "Updated to v1.2.0 · abc1234" with **What changed**: the entries from this list that are new since you last had it open. The version tag's window has the same button any time. An ordinary reload says nothing.
- **Problems log.** When something goes wrong in SuperSuit itself (an error on the page, a request the server couldn't answer), it is now kept in a short list instead of only in the browser's console. The version tag shows a red dot, and its window has **Problems**, with **Copy** for a bug report and **Clear**. Only what the code said about itself is kept: nothing from your documents or what you typed. A linked AI app reads the same list with `supersuit_problems`, so after it updates SuperSuit it can see whether the new version runs clean.

- **Version tag, and updating without signing in again.** The header shows the version and commit that is running. It turns to **Reload** when the page is older than the code on the computer, **Restart** when the server is, and **Update** when a check finds a newer version. One press downloads it, restarts the server if it has to and reloads the page, with everyone still signed in: a copy with no `JWT_SECRET` now keeps its login secret in `data/`, and `npm run start` starts the server again by itself. The assistant can do the same (`app_version`), and so can Claude Code or another AI app on the computer (`supersuit_version`, `update_supersuit`), for instance after it changed SuperSuit's own code.
- **The desktop app reads your papers with no internet, from the first run.** The installer now carries its own copies of the PDF, Word, zip, photo-data, QR and text-recognition (OCR) libraries, so a fresh install with no connection still reads a PDF. The web app is unchanged.

- **Inbox folder.** Point your scanner, or your downloads, at a folder on the computer and SuperSuit offers its new files under the drop zone: **Add them** puts each through the usual upload and moves it to the folder's **Added** folder. Nothing is deleted, a scan still being written waits, and you can tick **Add new files by themselves**. Set it up from the Documents panel; it works on the computer SuperSuit runs on, with no network. The assistant can look in the folder and add what is there.
- **Open a backup from the start screen.** An empty matter's start screen now offers **Open a backup**, for bringing in a matter you keep in SuperSuit on another computer or in a browser (File → Download full backup there).
- **A draft carries the proof for its figures.** A letter drafted from a window whose amounts or dates have a page pinned shows those pages above the paper, each one click away, and **List them as enclosures** writes them at the end of the letter.

- **A pinned page asks to be checked when the number changes.** If you change an amount or date after pinning its page, the box shows what it said when it was pinned and asks you to check; pin it again once you've looked.

- **Pin the page a number came from.** In any window, an amount or a date box offers **Pin its page** while you are in it. Pick the document and page (the receipt, the statement, the letter) and the box shows it from then on, like `Exhibit 3, Pg 1`; click it to open the page, change it or unpin. The assistant can list and set the same pins.

- **Trial incidents are kept in Testify.** What the jury saw or heard, logged under Ask for a mistrial, and a violation of the witness rule each become a Testify note when you log them.

- **More of what you type is kept in Testify.** What was done at a care visit, the note on a parenting-time exchange and what you saw on a repair visit each become a Testify note when you add the row, dated that day. Backing out of the form keeps nothing.

- **Keep a connector's answer in the case.** After you run a connector's tool in Settings → Connectors (a mail search, a records lookup), **Keep this in the case** adds the answer to your documents, headed with where it came from, what was asked and the day. The assistant can do it too in Agent mode, from a connector's read-only tools only.

- **Connectors you sign in to.** A connector that asks for a sign-in instead of a key (most hosted mail, drive and calendar services) now shows **Sign in** in Settings → Connectors. The service's own sign-in page opens in a new tab, you are sent back, and its tools are there. SuperSuit never sees your password; the sign-in is kept encrypted, renewed by itself, and forgotten with **Sign out**.
- **The recovery diary, letters and calls, and inspections write to Testify too.** What you write in the Recovery diary (what you couldn't do, who helped, anything else), **What was said or agreed** in Correspondence, and **What you saw and measured** after an inspection is also kept as a Testify note: one per day, call or visit, dated that day, and changed when you change the box. The window still keeps its own copy.

- **Packs can follow where the case is.** In Case → More → Packs, a lawsuit can tick **Hide what the case hasn't reached yet**: the Trial and After judgment tools stay out of the menus (and out of the AI's tools) until there is a trial or pretrial date on the calendar, a judgment or verdict, or one of those tools is already in use. When one comes on by itself you are told once, with where to turn it back off. Off unless you tick it; a pack you switch yourself stays as you set it, and nothing a pack saved is hidden.

- **Undo beside each change an AI app makes.** Settings → Claude Code → Recent calls now has **Undo** next to every call that changed the case. It puts the case back as it was before that change (later changes go back with it), and the version you leave stays in History.

- **A link of its own for each AI app.** Settings → Claude Code → Another AI app → **A link of its own for one app** gives one app its own token and name. Tick **Read only** and it can never change the case; remove it and your other apps stay connected.

- **Save a file from your AI app.** With the files switch on (Settings → Claude Code), you can tell the connected app "save the motion draft to my Documents folder": a draft, the calendar or the chronology is written to the folder you name. It never replaces a file.

- **Claude Desktop with a double-click.** **Settings → Claude Code → Another AI app → Claude Desktop → Download the extension** gives a `supersuit.mcpb` file. Double-click it and Claude Desktop installs SuperSuit's link, with no settings file to edit.

- **Connectors.** **Settings → Connectors** adds another service's tools (a calendar, a mail search, a records lookup, a program on your network) by its MCP address, for SuperSuit's own assistant to use. Read-only tools are offered at once; a tool that may act only after you tick **Let it act**, and only in Agent mode. You can run a tool yourself from the same window. Requests show in Privacy & network, offline mode blocks a connector outside your network, and the key is stored encrypted.

- **Add files from your AI app.** With the new switch **Let it add and save files on this computer** (Settings → Claude Code), you can tell Claude Code or another connected app to add a file or a folder by its path. Each file goes through the same upload as one you drop on the page, so its pages are read and it gets its label. Off by default; hidden files and files the upload doesn't read are refused, and a file already in the matter isn't added twice.

- **SuperSuit's skills in your AI app.** The chat's skills (Check deadlines, What's next?, Compare two versions and the rest) are offered through the link as prompts: slash commands in Claude Code, prompt choices in other apps. A blank in a skill's words, such as the name of a document, is something the app asks you for. Only skills this matter can use are listed.

- **Connect any AI app by address.** SuperSuit now answers MCP at `/mcp` on its own address, so Cursor, Claude Desktop, VS Code, LM Studio, Gemini CLI, Codex and anything else that speaks MCP can work on the open matter with the link token, with nothing to install. **Settings → Claude Code → Another AI app** gives the text to paste for each one. The same switches apply: off, read only, or allowed to change the case, with every change in History.

- **Documents as a list, a grid or pages.** The documents panel can show one line per document, a tile with each document's first page, or a tile for every page, in three sizes, and can be made wider. A document's name opens its full card in place.
- **Packs.** Sets of tools stay out of the menus until a matter needs them: everyday disputes, discovery, court procedure, motions, trial, after judgment, business records and farm records. Turn them on under Case → More → Packs; Ctrl+K still finds a hidden tool and offers to turn its pack on. A pack that is off isn't offered to the AI either, which helps a small model pick the right tool.

### Changed

- **Apps connected by address hear about changes.** When you turn a switch in Settings → Claude Code (or connect the tab, or turn a pack on), an AI app connected by SuperSuit's address now updates its tool list without a restart.

- **No model in SuperSuit, but one on the link.** When a step run by a connected AI app wants SuperSuit's own model and none is connected, the app is now told it can do the reading and comparing itself with SuperSuit's read tools, so the link is useful without setting up a model here.

- **Which AI app did what.** The Claude Code window names the app beside each call, and each change's History entry is named for the app that made it ("Cursor: add timeline event"). The plugin now tells the assistant to keep what you say happened as a Testify note in your own words.

- **What you tell the chat is a Testify note.** A chat message that says what happened, a story you tell to be split into facts, and an answer to one of the AI's questions are each kept as a Testify note, fingerprinted like the rest. My statements still shows where each was said.
- **What you write on the phone is a Testify note too.** A note typed in Call notes, the Recovery diary, Exchange log, Court day, Repairs, Work hours, Farm log, Walkthrough or Mail and service still fills its own record, and now also lands in Testify with its photos.
- **"What happened" in any window is a Testify note.** When you write in a window's What happened box (a dog bite, a scam, a billing dispute), the words are also kept as one Testify note named for that window; writing in the box again changes that note. A dated row you add from a one-line What happened box (an entry, an incident, an event) is a note of its own, dated that day.
- **Your Testify notes are your statements.** My statements lists every Testify note next to what you told the chat and the interview, the agent reads them before it asks you anything, and a statement typed there is saved as a Testify note.

### Fixed
- **A household, business or farm matter's Chronology no longer talks like a lawsuit.** It showed "the other side's admissions", a side filter, "Plaintiff's (ours)" and "Not yet answered" on every entry, and cited "Exhibit 1" where the rest of the screen says Document 1. Those parts show only on a lawsuit (or with Show court tools on); nothing saved changes. Its File menu says "My matters", not "My cases", and the long court form on its Overview (court, plaintiff, defendant, who to serve) is a short **Your details**: your state and county, and the address, phone and email that go on your letters.
- **The matter's name no longer vanishes from the top bar.** At a laptop's width the row of status chips squeezed the name to nothing and its tag sat on top of them. The name keeps its room now and the chips wrap; the language list isn't cut to "Eng" either.
- **Dates on the records home read as dates** ("due Jan 21, 2027", not 2027-01-21), in Your records, the Records overview, under each date in Coming up, and on each Testify note.
- **The Claude Code plugin now updates.** Its version was pinned at 1.0.0, and Claude Code fetches a new copy only when the version changes, so people who installed it never got later commands or fixes. The pin is gone (each commit counts); run `/plugin marketplace update supersuit` once to pick up what you missed.
- **The records tools answer an assistant in dollars.** The matter keeps money in cents, and the tax-time packet, proof packet, sales log, vehicle log and emergency binder answered with the bare number (`"expenses": 333415`), which reads as $333,415. They now say `$3,334.15`. What is saved doesn't change.
- An assistant's step that counts one of something says it as one ("1 thing waiting on you").
- **Fields and animals by name.** The assistant can log field work on "the kitchen garden" and a treatment for "Bessie" without first looking up ids, and "harvest", "spray" or "plant" are read as the work they mean. A name that matches nothing answers with the names there are.
- **Dates and renewals by name.** "Mark the truck registration renewed" works without looking up its id.
- **Equipment by name.** The assistant can log a service or mark something sold by the item's name ("the utility tractor") instead of its id, and work described in its own words ("250-hour service") is kept as written.
- **A tool call that named the wrong arguments no longer looks like it worked.** What was left out is now the first thing in the answer, "Unknown action" names the action given and the ones there are, and the sales log takes a sale given flat (`item`, `quantity`, `price`, `date`) instead of answering with unchanged totals.
- **A tool understands an argument under its other name.** `list_documents` answers with `ref` and `read_pages` takes `document`; an assistant that passed `ref` (or `words` for `query`, `when` for `date`) got an error and had to try again. Now it is read as the argument it means, and the answer says so (`readAs`). Small models trip on this most.
- **The assistant tidies up its windows.** Asked to show one window after another (`show_on_screen`), it left each one open behind the next. Now the window it opened before closes when it opens another, unless you typed in it or its suggestions are still waiting there; it is told which stayed. A window you opened yourself is never closed.
- An assistant could save a date the calendar doesn't have (a renewal due February 30). Every tool now refuses one before it runs and says why, so the assistant gives the date again.
- `show_on_screen` said it had opened a page the document doesn't have, and a second page while one was open did nothing. It now refuses a page past the end, swaps the open page for the one asked for, and answers with the page that is showing. "timeline" is taken as the Chronology tab.
- Claude (through the plugin or the address) was offered every tool whatever the matter: about 500, most of them for a lawsuit, on a household's or farm's records. A pack that is off for the matter now keeps its tools out of the list, as it does in SuperSuit's own chat (about 220 on a records matter). A call to one of them says which pack to turn on, and turning it on brings them.
- On a records matter (a household's, a business's, a farm's) the assistant's `whats_next` gave a lawsuit's steps ("add the court and the case number"). It now gives the list the Next steps panel shows there: what is due, what needs a look, what is missing.
- The discovery plan cited federal rules beside its proposed dates in a state court. It cites them only in a federal court now. A conference date that isn't on the calendar (month 13) was kept and counted from; it is refused.
- In Spanish, Next steps and the situations list stayed half in English ("Responder their 1 interrogatory"): a sentence with a marked legal term in it was never matched. Those sentences are now translated whole, and the five "Where you are" lines have Spanish.
- Next steps said "Answer their 1 interrogatory by Nov 13" weeks after Nov 13. A response date that has gone by now reads "due Nov 13, 2026, now passed", and the step points at Ask for more time.
- A new test calls every one of the assistant's tools (about 500) with nothing and with every argument filled, on an empty matter and a sample one, and fails if any answers with a code error instead of words.
- A long window whose main button is halfway down opened scrolled to that button, past its own first boxes. Windows open at the top.
- The assistant could pin a page to an amount no window has, where nobody would see it. `pin_source` now pins only a box or a list row that is on the screen, says which those are, and takes a row by the name a person would say ("Bag item: Suit").
- Claude Code's `supersuit_problems` got a server error instead of the list: the plugin's route looked for a signed-in person where there is only the link. Found by using the plugin on a demo matter.
- `show_on_screen` can press a next step's button for you (`step: 1`) when the button only opens a window or a tab; `whats_next` marks those steps. A button that drafts or adds something stays yours.
- `look_at_screen` now gives the matter's name as the header shows it, and `show_on_screen`'s search lists windows named with the words before ones that only mention them in a description.

- **A renamed backup still opens.** A full backup whose name no longer ends in `.zip` was read as a case file and refused. It is now told by its contents.

- **Desktop app, first run.** The installed app opened on the page that offers the demo and the download. It now opens on sign-in, and on a fresh install that page starts on **create the account for this computer** and says what the first account is.

- **Records matters.** A few windows still said "case" and "exhibits" in a household, business or farm matter (the interview's choices, saved court opinions, the filings library, Before you send); they use records words now.
- **Discovery deficiencies.** When the AI can't rate any response, the message says so and points to the connection, where it used to say it had suggested ratings for 0 and asked you to accept them.

- **Evening dates, the last places.** A comment in the deadline digest, a public-records finding handed to the AI and a document's custody line in the mock trial are dated the day it was where you are, not the next day (from late afternoon on in US time zones).

- **Evening dates.** In US time zones, from late afternoon on, several tools took tomorrow as today: the countdowns and "has passed" warnings in fourteen everyday-dispute tools, the parenting plan and Enforce an order, the month and year reviews, the day shown beside a statement, and a backup's file name. They now use the day where you are.
- **Location history** showed each visit's day and time on the UTC clock, so an evening visit read as the next day. Visits now show on this computer's clock; a time the export wrote with its own offset is kept as written.
- **Sorting by date** put the same day written two ways ("2026-03-06" and "March 6, 2026") in the wrong order in US time zones.

## 1.1.0

SuperSuit as everyone's record keeper: records for a home, a farm or a business get their own words and their own tools, and Testify becomes the one place for what you write down.

### New

- **Records matters speak in their own words.** A personal, business or farm matter says Document, not Exhibit, on the screen, in the agent's replies and in what you export.
- **Start with your papers.** A pile of papers is sorted as it comes in, and a connected model can name each one and read a receipt's payee and total.
- **This month and This year.** A month or a year of a matter on one page: money, sales, notes, service, dates. The year sets itself beside the year before.
- **Paper behind the money.** Which payments have a document behind them, the kept page that looks like the paper for the ones that don't, and equipment costs that never made it into Money.
- **Work your records.** Four playbooks for records (where things stand, close out the month, tax time, before sharing), offered on the main screen when their time comes.
- **Search all matters** now includes matters shared with you.
- **Reader bench** rates a model on naming papers.
- **Take a note from a page.** In the page viewer, drag a square around what matters: its words are read and saved as a Testify note that names the document and page.
- **Testify on the phone** takes when it happened, where and who was there.

### Changed

- **Testify is the journal.** One place for notes: a note can say when it happened, where and who was there, and the log prints with fingerprints. The separate incident journal is gone from the menus; its entries moved into Testify with their old numbers and fingerprints.
- The landing page shows both sides at the top: cases and records.
- The farm sample has a payment to link and one with no paper.
- **The agent says less.** Replies are a paragraph or two, and next steps come as buttons under the reply that you can click.
- **The Claude Code plugin is named supersuit.** Install `supersuit@supersuit`; settings made under the earlier name are still read.
- With offline mode on, the case map no longer loads its street map from the internet; the pins stay.

### Fixed

- Dates stamped "today" used the UTC day, so in the evening in the Americas some read tomorrow. They use your own day now.

## 1.0.0

The first release, and the first under the name SuperSuit (formerly OpenCase): a private place for your documents, records and cases. Cases, backups and links made under the old name keep working.

### New

- **The workspace.** Documents with Bates numbers, page images and searchable text (scans are read with OCR); a chronology where each fact cites the page that proves it; claims and relief; discovery for both sides with rules-aware deadlines; a clerk calendar; and a case board with a proof chart.
- **Drafting and filing.** Document templates on pleading paper, a motion builder, discovery responses, a check before you file, one PDF package for the court, and a production zip with an index, privilege log and redactions.
- **Trial preparation.** Mock trial with an AI jury that votes count by count, hearing prep, deposition practice, exam outlines, exhibit foundations, a trial notebook and a live trial mode.
- **An AI agent that works the case.** Over 400 tools, the same functions the buttons call. It shows each step, a run can be undone in one click, big jobs get a plan first, and subagents share a limit you set. Built to work with small local models through LM Studio, or with your own OpenAI, Anthropic or Gemini key.
- **Phone apps from a QR code.** Scanner, Testify, Quick log, Recorder, Receipts, Mileage, Court day and more. They work without a signal and send when back in range; nothing goes into the case until you accept it.
- **Records for the rest of life.** Home, farm and business records (inventory, important papers, insurance, loans, sales, expenses, equipment, payroll, contracts, farm logs), step-by-step help for everyday disputes, and a channel for a TV at the farm stand or in a waiting room.
- **A desktop app** for Windows, macOS and Linux that brings its own local AI model and updates itself, alongside running the server with Node or Docker.
- **A demo in the browser.** Five fictional cases, no account, with a recorded agent run on each.
- **Spanish** for the main screen, and translation of a page's text.
- **Connections.** Plugins, an MCP server, and a Claude Code plugin that gives Claude Code the same tools.

### Good to know

- Your case stays on your computer unless you turn on the cloud copy on your own server. The AI runs where you point it.
- AI answers are drafts to check. SuperSuit is not a lawyer and does not give legal advice.
- The desktop installers are not signed with a publisher's certificate yet, so Windows and macOS warn the first time you open one. `docs/DESKTOP.md` says how to open it.
