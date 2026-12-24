# Swellmark

A YouTube growth tool that runs on your own PC: keyword research, video scorecards, channel tracking, standouts, audits, best time to post, a writing workshop, a coach, voiceovers, uploads, TikTok drafts, a browser extension, and a connection to Claude.

It is an original product. It is not made or endorsed by YouTube, TikTok or Voicebox.

## Install it

**[Download the newest version](https://github.com/ArcadiaLauncher/Swellmark/releases/latest)**: run the `Swellmark-Setup` file, then open **Swellmark** from the Start menu or desktop. There is nothing else to start. With no keys it shows **made-up sample data**, marked with a yellow bar, and uploads are practice runs.

- Your keys, data and videos are in `C:\Users\<you>\Swellmark`. Updating or uninstalling the app leaves that folder alone.
- It updates itself: it checks GitHub when it opens and every hour, and installs when you restart or close it.
- The installer is not signed. Windows may show "Windows protected your PC".
- While it is open, the app listens on port 4310, on this computer only. Signing in to Google or TikTok and the browser extension need that.

To build the installer from the code yourself (needs [Node.js](https://nodejs.org) 22.13 or newer), run these, then run the new file in `release`:

```powershell
npm install
```

```powershell
npm run installer
```

## Add your keys

In Swellmark, open **Settings**, paste each key into its box and press **Save**. Swellmark checks that the key works, then restarts by itself to use it. Keys are kept in `.env.local` in your Swellmark folder and are never shown again.

### 1. YouTube data (free)

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create a project.
2. Under **APIs & Services > Library**, switch on **YouTube Data API v3**.
3. Under **Credentials**, create an **API key** and restrict it to that API.
4. Paste it into **YouTube API key** in Settings. Sample data turns off.

Google allows 100 searches, 100 uploads and 10,000 other units a day. Swellmark saves answers (searches for 24 hours) and shows its count in Settings.

### 2. Your channel and uploads (free)

1. In the same project, also switch on **YouTube Analytics API**.
2. Set up the **OAuth consent screen** as External and add your own Google account as a **test user**.
3. Create an **OAuth client ID** of type **Web application** with this redirect address: `http://localhost:4310/auth/callback`
4. Paste the client ID and client secret into Settings, press **Save**, then press **Sign in with Google**.

While the Google app is in "Testing", Google ends the sign-in after 7 days and you connect again.

### 3. Claude

There are two separate ways to use Claude.

**From the Claude app or Claude Code (uses your normal Claude plan).** Claude can research keywords, audit channels and upload videos for you. See "Connect Claude" below.

**Inside Swellmark (paid by use).** The workshop, coach and thumbnail review need a [Claude Console](https://platform.claude.com/) account, which is billed separately. Paste a Console key into **Claude key** in Settings, or run `ant auth login` ([ant CLI](https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart)) and set `CLAUDE_AUTH=profile` in `.env.local` (**File > Open keys file**). It uses Claude Opus 5.6 at $4 per million tokens in and $20 out, only when you press a button. It stops at the monthly limit in Settings (default $5), by Swellmark's own estimate. Set a limit in the Console too.

### 4. TikTok drafts (free, optional)

Searching TikTok, saving videos and posting on TikTok's own page need no keys. Keys are only for sending a video straight to your TikTok inbox, where you finish and post it in the TikTok app.

1. On [TikTok for Developers](https://developers.tiktok.com/apps/), create an app, add a **Sandbox**, and add your own TikTok account as a target user.
2. Add **Login Kit** for desktop with this redirect address: `http://127.0.0.1:4310/auth/tiktok/callback`
3. Add the **Content Posting API** with the `video.upload` permission.
4. Paste the client key and client secret into Settings, press **Save**, then press **Sign in with TikTok**.

TikTok does not approve apps that only post to your own account, so stay in the Sandbox. TikTok decides what a Sandbox may send.

## Voiceovers

Install [Voicebox](https://voicebox.sh), a free app that makes speech on your own PC, and keep it open. On Swellmark's **Voiceover** page, press **Download voices** once, pick a voice and press **Make voiceover**. Finished WAV files go to the `voiceovers` folder inside your Swellmark folder. Voices you made in Voicebox show up too.

## Connect Claude

**Claude Code**, for all your projects: copy the command shown in Swellmark under **Settings > Claude** and run it once in PowerShell.

**Claude desktop app:** open **Settings > Developer > Edit Config**, add this inside `mcpServers`, then restart the app:

```json
"swellmark": {
  "command": "C:/Users/<you>/AppData/Local/Programs/swellmark/Swellmark.exe",
  "args": ["C:/Users/<you>/AppData/Local/Programs/swellmark/resources/app.asar/desktop-dist/mcp.mjs"],
  "env": { "ELECTRON_RUN_AS_NODE": "1" }
}
```

Swellmark does not need to be open. To upload, put the video in the `videos` folder inside your Swellmark folder and ask something like: "Upload tycoon.mp4 to my channel, write the title and description with me first."

- Claude can upload only from that folder (`UPLOAD_FOLDER`).
- Its uploads always start **private**. Making one public or scheduling it is a separate step that Claude asks to run. Avoid choosing "always allow" for `set_video_visibility`.
- Keep Claude open until the upload is finished.

## Browser extension

1. Open Swellmark. The extension works only while it is open.
2. In Chrome or Edge open `chrome://extensions` and switch on **Developer mode**.
3. Press **Load unpacked** and choose the `extension` folder.

A small button appears on YouTube videos and searches. It reads only the page address, never the page. If you change `PORT`, change it in `extension/manifest.json`, `background.js` and `content.js` too.

## Custom scores

"3x usual", demand, competition, views per hour, engagement, audits and best time are Swellmark's own estimates, and each one explains its formula on screen. The exact formulas are in `shared/metrics.ts`.

**With real data they are off until you switch them on.** [Google's rules](https://developers.google.com/youtube/terms/derived-metrics-policy) let apps calculate their own metrics only after Google approves them. To apply, use [this form](https://support.google.com/youtube/contact/yt_api_form) with "Analytics & Reporting" as the use case. After approval, switch them on in Settings. Using them without approval can cost you your API access.

Without scores you still get search results, related terms, view counts, tags, checklists, tracking, trending, your private statistics, the workshop, the coach and uploads.

## What it does not do

| Left out | Why |
|---|---|
| Real search volume | YouTube does not publish it. Demand is an estimate from ranking videos. |
| TikTok results inside the app | TikTok gives its search only to approved researchers, so searches open on TikTok. |
| Posting to TikTok without the TikTok app | TikTok limits that to apps it has reviewed, and does not accept personal ones. |
| Cutting clips, AI-drawn thumbnails | Each needs another paid service. |
| Editing videos already on YouTube | Only the visibility of videos uploaded here can change. Use YouTube Studio for the rest. |
| Alerts while the app is closed | It checks when you open it. |
| Human coaching, courses, Instagram, teams | Out of scope for a one-person tool. |
| Running on a website | It keeps your sign-in on your PC. Hosting needs accounts, a hosted database and Google's app review. |

## For development

`npm run check` checks types and `npm test` runs all tests. `npm run desktop` opens the app from the code. `npm start` still runs it in a browser at http://localhost:4310, with its own separate `.env.local`, `data` and `videos` in this folder.

To release: raise the version in `package.json`, `package-lock.json` and `server/mcp.ts`, give it a section in `CHANGELOG.md`, commit, then push a tag such as `v0.5.1`. GitHub tests it, builds the installer and publishes it. **Every installed copy then updates itself, so test first.**

| Folder | What is in it |
|---|---|
| `desktop/` | The Windows app: window, icon and build script |
| `release/` | The built installer. Ignored by git. |
| `shared/` | Types and every formula |
| `server/` | Local server, YouTube, TikTok, uploads, voiceovers, Claude, and `mcp.ts` for the Claude connection |
| `web/` | The app's screens |
| `extension/` | The browser extension |
| `tests/` | Tests, using stand-ins for Google, Claude, TikTok and Voicebox |
| `data/` | Data from the browser version. Ignored by git. |

Credits are in [CREDITS.md](CREDITS.md). Known gaps are in [docs/known-issues.md](docs/known-issues.md).
