# SuperSuit desktop app

One install that runs everything on your own computer: the SuperSuit server, the app in its own window, and a
local AI model. Nothing is sent anywhere unless you choose a cloud AI provider in AI settings.

## First run

The first time it opens, SuperSuit asks how to run the AI:

- **Download a starter model** (a few GB, once). It runs with the bundled llama.cpp server.
- **Use a model I already have**: pick a `.gguf` file.
- **Use LM Studio**: if LM Studio is already running its server on port 1234, SuperSuit uses it and skips this
  step.

You can change this later under **File → AI model…**. **File → Open data folder** shows where your cases are kept
(the app-data folder for SuperSuit on your system). Back them up like any other files.

## Download

Get the installer for your system from the [releases page](https://github.com/swantech-stephen/SuperSuit/releases):
`.exe` for Windows, `.dmg` for macOS (Apple silicon), `.AppImage` for Linux. If no release is listed yet, build it yourself (below) or
run the server with `npm install` and `npm run start`.

## Updates

Once a day, SuperSuit checks GitHub Releases for a newer version. If there is one, it shows the release notes and
asks: **Download and install**, **Later** or **Skip this version**. Nothing downloads until you choose, and it asks
again before restarting. Your cases stay where they are. **File → Check for updates…** checks now; untick
**File → Check for updates automatically** to stop the daily check. On macOS, updates install only on a signed
build (an Apple rule); an unsigned build shows the update and you download it from the release page.

## Building the installers

The **Desktop app** workflow (Actions tab, or a `v*` tag) builds a Windows installer, a macOS disk image and a
Linux AppImage, and attaches them to the run. To build on your own computer:

```bash
cd desktop
npm install
node fetch-runner.js
npm run dist
```

`fetch-runner.js` downloads the latest llama.cpp release for your system into `desktop/runner`. Without it the
app still builds, and the setup screen offers only LM Studio. `npm start` runs the app without packaging it.

## No internet needed

In a browser, the workspace loads its PDF, Word, zip and text-recognition libraries from public CDNs the first time,
then keeps them. The desktop app carries its own copies (`desktop/page-libs.js`): `npm run prepare-app` copies them
from `desktop/node_modules` into `app/page-libs`, and the app sends each of those requests to its own copy. Map
tiles, a cloud AI and anything else on the internet still need a connection.

## Bringing in a matter you already have

The desktop app keeps its own data, apart from a SuperSuit you ran in a browser or on another computer. To move a
matter: there, **File → Download full backup** (the case and its original files in one `.zip`); in the desktop app,
**Open a backup** on the start screen, or **File → Import case file or restore a backup**.

## Checking a first run

`dev tools/desktop-smoke.js` starts the app from a fresh home folder and walks the first run: the AI setup window,
**Continue without downloading**, creating the first account, then adding a file in the workspace. It saves a
picture of each screen and exits 1 if a step fails.

```bash
(cd desktop && npm ci && npm run prepare-app) && xvfb-run -a node "dev tools/desktop-smoke.js"
```

## Releasing

**From the browser, no git needed.** On GitHub: **Actions** → **Desktop app** → **Run workflow**, type the version
(like `1.2.0`) and press **Run workflow**. It builds all three systems (about 20 minutes) and puts the installers,
plus the `latest*.yml` files updates read, in a **draft** release named for that version. Its notes are the
changelog's entry for the version, or what is under **Unreleased** when the version has no entry yet. Then open the
draft under **Releases**, read it over and press **Publish release**: publishing makes the tag, and the installers are
at `releases/latest` for anyone to download. Leave the version empty for a test build; its installers are attached to
the run and nothing is released.

**From a tag.**

1. Write the version's entry in `CHANGELOG.md` (`## 1.2.0`). `npm run changelog` lists what was merged since the
   last release as a starting draft; rewrite it by what a user would notice.
2. Push a tag such as `v1.2.0`. The workflow sets that version, builds all three systems and uploads the
   installers to a **draft** release as above. The changelog entry becomes the release's notes and what the app
   shows before updating; the workflow stops at once if the entry is missing.
3. Open the draft under Releases, read it over and publish it. Or tick **Publish the release** when you start the run in step 2: the draft is then published by itself once all three builds have finished (if one fails, it stays a draft).

Unsigned builds add a line to the notes on how to open the installer.

## Signing

Unsigned installers work, but Windows SmartScreen and macOS Gatekeeper warn on first open (on macOS, right-click
the app and choose **Open**). To sign, add these in the repository's **Settings → Secrets and variables →
Actions**; the workflow uses whichever are set:

| Secret | What |
|---|---|
| `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD` | Windows code-signing certificate (`.pfx`, base64) and its password |
| `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD` | Apple "Developer ID Application" certificate (`.p12`, base64) and its password |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | For notarization: your Apple ID, an app-specific password and your team ID |

A Windows certificate comes from a certificate authority (or Azure Trusted Signing); the Apple ones need an Apple
Developer membership.

## How it fits together

- `desktop/prepare.js` copies the app (server, pages, `modules/`, `styles/`) into `desktop/app`.
- `desktop/main.js` starts that server inside the app, with its data in the app-data folder and a saved login
  secret, then opens the window. Links to other sites open in your browser.
- `desktop/runner.js` decides at start: something already answers on port 1234 (LM Studio), a chosen model
  with the bundled runner, or the setup screen. The runner listens on 127.0.0.1 only and stops when you quit.
- `desktop/models.json` lists the starter models offered for download.
