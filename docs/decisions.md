# Decisions

1. **Runs on the user's PC, not a website.** Google sign-ins and files stay local, there are no hosting costs, and Claude can upload local files. Hosting later means replacing `server/db.ts` and adding accounts.
2. **Custom scores are off with real data until approved.** Google's developer policy III.E.4.h and its derived metrics policy require it. Read on 2026-12-24.
3. **Nothing is scraped.** No undocumented YouTube addresses, and the extension reads only the page address.
4. **Uploads from Claude start private.** (Replaced by decision 24.) Going public is a separate tool, so the user approves it separately.
5. **Visibility changes only on videos uploaded here.** (Replaced by decision 24.) YouTube does not report the AI-content answer back, so an update to any other video could erase it.
6. **Sample and real data use separate database files**, so they can never mix.
7. **Usual views = median of up to 30 other uploads of the same kind, at least 3 days old.** A median ignores one lucky hit.
8. **The desktop app uses Electron.** The server is already Node code, so it runs inside unchanged. The window reaches it through `swellmark://app`, not a web server. A listener on 127.0.0.1:4310 stays only for Google's sign-in reply and the extension.
9. **The installed app keeps its files in the user's profile (`~/Swellmark`), not AppData.** The Claude app sees a private copy of AppData, so its uploads and the app's data would drift apart.
10. **Keys are typed in Settings, not in a file.** The page can send keys in but never read them back; it only learns which ones are filled in. They are still stored as plain text in `.env.local`, so the Claude connection can read them too.
11. **Updates come from this repository's GitHub releases.** GitHub builds each one from a version tag. The app checks the download against the SHA-512 in the release. That catches damaged files, not a stolen account: whoever can publish here can run a program on every user's PC, so the account needs two-factor sign-in.
12. **TikTok search opens TikTok itself.** Its only search API is for approved researchers, and scraping breaks rule 3. Read on 2026-12-24.
13. **TikTok gets drafts, not posts.** (Replaced by decision 24.) Direct posting from an unreviewed app is private only, and TikTok does not accept apps for one person's accounts. A draft needs only `video.upload`, and the user keeps the last step.
14. **TikTok data has its own file (`tiktok.db`).** It is never sample data, so it must survive the switch from sample to real YouTube data.
15. **Voices come from Voicebox on this computer.** It is free and private. Swellmark only adds a ready-made voice or starts the voice download when the user asks.
16. **One Google sign-in replaces the YouTube key.** Public lookups use the sign-in when there is no key, so the user makes one thing instead of two. A saved Google client therefore switches sample data off.
17. **Google's Personal mode is the recommended setup.** It makes the project and the client in one step, with no test users or 7-day limit. The `apis` part of the link is undocumented, so step 2 still asks the user to check that both APIs are on.
18. **The app picks up keys only when asked.** After a button press it looks at newly copied text and new `client_secret*.json` files for up to 15 minutes, for that kind of key only. The page learns how it went, never the key.
19. **The workshop writes with Qwen on this computer by default.** It is free and private. When Qwen is missing the app says so. It never switches to Claude by itself, because that costs money. (The coach and thumbnail review stayed with Claude until decision 21.)
20. **Swellmark starts Ollama only when the workshop needs it**, without passing on any keys, and stops only the copy it started.
21. **Qwen also runs the coach and thumbnail reviews by default.** The user chose this on 2026-12-24. One setting, `WORKSHOP_AI`, covers all of it; the name stays so existing key files keep working. Reviews use the separate `qwen3-vl` model, because the writing model cannot see pictures.
22. **The draft and coach chats stay in the app's own browser storage**, not the database. They are personal notes for this window, and "Delete everything" clears them.
23. **Own TikTok numbers come from the Display API** (`user.info.stats`, `video.list`; read on 2026-12-24). Answers are kept 10 minutes. TikTok gives no history, so the follower count is noted once a day. The sign-in asks only for these. TikTok scores follow the same on/off switch as YouTube scores.
24. **YouTube and TikTok posts go through Buffer.** The user chose this on 2026-12-25 and had the TikTok drafts, the link to TikTok's upload page and the direct YouTube upload removed, knowing Buffer cannot set YouTube tags or thumbnails. TikTok will not approve a personal app, and Buffer already has approval. Its free plan includes the API. The user makes the account and the key. The post step runs once and is never repeated by itself: when Buffer's answer is unclear, the app says to look first, because a second try could post twice. Claude's YouTube posts are private unless the user asks for something else. Google sign-in now asks only to read.
25. **Swellmark sends no answer about AI-made content.** The user adds those labels on YouTube and TikTok. Nothing is sent, not even "no", and the pages say so.
