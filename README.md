# Swellmark

A YouTube growth tool that runs on your own PC: keyword research, video scorecards, channel tracking, standouts, audits, best time to post, your own TikTok numbers, a writing workshop, a coach, voiceovers, posting to YouTube and TikTok, a browser extension, and a connection to Claude.

It is an original product. It is not made or endorsed by YouTube, TikTok or Voicebox.

## Install it

**[Download the newest version](https://github.com/ArcadiaLauncher/Swellmark/releases/latest)**: run the `Swellmark-Setup` file, then open **Swellmark** from the Start menu or desktop. There is nothing else to start. With no keys it shows **made-up sample data**, marked with a yellow bar. Posting is always real.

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

Open **Settings** in Swellmark. Its buttons open the right pages, and the desktop app picks up the key you download or copy, checks it and restarts. You can also paste keys yourself. They are kept in `.env.local` in your Swellmark folder and are never shown again.

### 1. YouTube (free)

Use the Google account that owns your channel for every step.

1. Press **Open Google's page**. Choose **Desktop app**, tick the terms, press **Continue**, then **Download JSON**. Swellmark finds the file in Downloads.
2. Press the two buttons in step 2 and **Enable** each one. If Google shows **Manage**, it is already on.
3. Press **Sign in with Google**, pick the same account as in step 1, and tick every box. If Google says "restricted to personal use only" (`client_user_mismatch`), you picked a different account.

That covers public data, and your statistics. Google calls this a [Personal mode](https://support.google.com/cloud/answer/15544987) app: only your account can use it, there is no app review, and the sign-in does not end after 7 days.

If you already made a "Web application" client, it still works with the redirect address `http://localhost:4310/auth/callback`.

### 2. YouTube API key (optional)

Only needed to look up videos and channels without signing in. Create one under **Credentials** in the same project, and restrict it to **YouTube Data API v3**.

Google allows 100 searches and 10,000 other units a day. Swellmark saves answers (searches for 24 hours) and shows its count in Settings.

### 3. Claude

There are two separate ways to use Claude.

**From the Claude app or Claude Code (uses your normal Claude plan).** Claude can research keywords, audit channels and post videos for you. See "Connect Claude" below.

**Inside Swellmark (paid by use).** Only needed if you choose Claude instead of Qwen for writing, coaching and thumbnail reviews. It needs a [Claude Console](https://platform.claude.com/) account, which is billed separately. In Settings press **Open Claude's key page**, create a key and copy it, or run `ant auth login` ([ant CLI](https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart)) and set `CLAUDE_AUTH=profile` in `.env.local` (**File > Open keys file**). It uses Claude Opus 5.6 at $4 per million tokens in and $20 out, only when you press a button. It stops at the monthly limit in Settings (default $5), by Swellmark's own estimate. Set a limit in the Console too.

### 4. Posting to YouTube and TikTok (free, optional)

**YouTube** needs only your Google sign-in from step 1, with every box ticked. Videos go straight to your channel, up to 100 a day, and YouTube publishes scheduled ones itself.

**TikTok** videos go live on your profile by themselves, right away or at a set time. They never land in your TikTok inbox or drafts. They go through [Buffer](https://buffer.com), because TikTok keeps posts from personal apps private and Buffer is a service it allows. Buffer is free for up to 3 accounts. It allows 15 TikToks a day, up to 10 waiting for their time, and about 1,000 requests in 30 days.

1. Make a free Buffer account and connect your TikTok there.
2. Open [Buffer's API page](https://publish.buffer.com/settings/api) and create a key. If it asks, allow reading your account, and reading and writing posts and assets.
3. Paste the key into **Settings > Posting to TikTok** and press **Save**.

TikTok videos can be up to 1 GB. TikTok may block videos posted close together as spam, so Swellmark warns you when two are less than an hour apart, or when you choose a video you already posted there. Move or cancel a waiting TikTok under **Coming up**, and a waiting YouTube video in YouTube Studio. If a post fails while you are away, **Did not go out** at the top of Overview says why and what to do. Add a YouTube thumbnail and the paid promotion label in YouTube Studio. Swellmark never adds an AI label: add it yourself when a video needs one. TikTok sounds cannot be added, so put any music in the video first.

### 5. Your TikTok numbers (free, optional)

Searching TikTok and saving videos need no keys. Keys from TikTok let Swellmark show your own followers and video numbers in Overview, Audit, Best time and Coach.

1. On [TikTok for Developers](https://developers.tiktok.com/apps/), create an app, add a **Sandbox**, and add your own TikTok account as a target user.
2. Add **Login Kit** for desktop with this redirect address: `http://127.0.0.1:4310/auth/tiktok/callback`
3. Add the scopes `user.info.stats` and `video.list`.
4. Paste the client key and client secret into Settings, press **Save**, then press **Sign in with TikTok**.

TikTok shares totals only: no views per day, watch time or traffic sources, and nothing about other people's accounts.

TikTok does not approve apps made for your own account, so stay in the Sandbox.

## Writing and coaching with Qwen

Qwen writes in the workshop, answers in the coach and reviews thumbnails. It runs on your own PC through [Ollama](https://ollama.com/download). It is free and private. Install Ollama, run `ollama pull qwen3:14b` once (about 9 GB), and Swellmark finds it and starts Ollama when needed. For thumbnail reviews, also run `ollama pull qwen3-vl:8b` (about 6 GB). To use Claude instead, choose it under **Settings > Writing and coaching**.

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

- Claude can post only from that folder (`UPLOAD_FOLDER`).
- Its YouTube posts are **private** unless you ask for something else. TikTok posts are public right away, or at the time you ask for. Avoid choosing "always allow" for `upload_video`, `post_tiktok` and `change_scheduled_tiktok`.
- Keep Claude open until the video is uploaded.

## Browser extension

1. Open Swellmark. The extension works only while it is open.
2. In Chrome or Edge open `chrome://extensions` and switch on **Developer mode**.
3. Press **Load unpacked** and choose the `extension` folder.

A small button appears on YouTube videos and searches. It reads only the page address, never the page. If you change `PORT`, change it in `extension/manifest.json`, `background.js` and `content.js` too.

## Custom scores

"3x usual", demand, competition, views per hour, engagement, audits and best time are Swellmark's own estimates, and each one explains its formula on screen. The exact formulas are in `shared/metrics.ts`.

**With real data they are off until you switch them on.** [Google's rules](https://developers.google.com/youtube/terms/derived-metrics-policy) let apps calculate their own metrics only after Google approves them. To apply, use [this form](https://support.google.com/youtube/contact/yt_api_form) with "Analytics & Reporting" as the use case. After approval, switch them on in Settings. Using them without approval can cost you your API access.

Without scores you still get search results, related terms, view counts, tags, checklists, tracking, trending, your private statistics, the workshop, the coach and posting.

## What it does not do

| Left out | Why |
|---|---|
| Real search volume | YouTube does not publish it. Demand is an estimate from ranking videos. |
| TikTok results inside the app | TikTok gives its search only to approved researchers, so searches open on TikTok. |
| Posting straight to TikTok, without Buffer | TikTok keeps posts from unreviewed apps private, and does not accept personal ones. |
| Cutting clips, AI-drawn thumbnails | Each needs another paid service. |
| Editing videos already on YouTube | Use YouTube Studio, also to change who can see them. |
| Alerts while the app is closed | It checks when you open it. |
| Human coaching, courses, Instagram, teams | Out of scope for a one-person tool. |
| Running on a website | It keeps your sign-in on your PC. Hosting needs accounts, a hosted database and Google's app review. |

## For development

`npm run check` checks types and `npm test` runs all tests. `npm run desktop` opens the app from the code. `npm start` still runs it in a browser at http://localhost:4310, with its own separate `.env.local`, `data` and `videos` in this folder.

Before every release, run `npm run preview` and look at what changed at http://localhost:4330. It uses made-up data and cannot post. Then `npm run preview:app -- 0.12.0` (the version it will become) builds a preview installer in `release/preview`, and `scripts/install-preview.ps1` puts it on this computer only, with your real data. The real release replaces it by itself.

To release: raise the version in `package.json` and `package-lock.json`, give it a section in `CHANGELOG.md`, commit, then push a tag such as `v0.5.1`. GitHub tests it, builds the installer and publishes it. **Every installed copy then updates itself, so test first.**

| Folder | What is in it |
|---|---|
| `desktop/` | The Windows app: window, icon and build script |
| `release/` | The built installer. Ignored by git. |
| `shared/` | Types and every formula |
| `server/` | Local server, YouTube, TikTok, Buffer, voiceovers, Claude, and `mcp.ts` for the Claude connection |
| `web/` | The app's screens |
| `extension/` | The browser extension |
| `tests/` | Tests, using stand-ins for Google, Claude, TikTok, Buffer, Ollama and Voicebox |
| `data/` | Data from the browser version. Ignored by git. |

Credits are in [CREDITS.md](CREDITS.md). Known gaps are in [docs/known-issues.md](docs/known-issues.md).
