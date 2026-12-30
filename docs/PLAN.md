# Swellmark: one-page plan

**What it is:** an original YouTube growth tool that runs on your own PC. It covers the same kinds of features as vidIQ, with its own name, look, wording and code.
**Core job:** "Show me what is beating a channel's normal, and help me make and upload the next video."
**Signature idea:** the *mark*, a line drawn at a channel's usual views. Every video is shown above or below it.

## Rules that shaped the design (read from Google's docs, 24 Dec 2026)

- **Custom scores need Google's approval.** YouTube's API rules ban metrics calculated from its data (views per hour, outlier multiples, keyword scores) until Google accepts the app for "Analytics & Reporting" use. So scores are fully on with sample data, and off with real data until you switch them on after approval.
- **Daily limits:** 100 searches, 10,000 units for everything else. Every answer is cached and counted.
- **No scraping.** Nothing is read out of YouTube's pages. The extension takes only the video ID or search words from the address bar.
- **Statistics are deleted after 30 days** unless Google approves longer.

## Feature checklist

Needs: **K** = YouTube Data API key, **S** = Google sign-in (YouTube Analytics), **C** = Claude, **A** = Google's approval for custom scores with real data, **-** = nothing.

| # | Feature | Needs | Milestone |
|---|---|---|---|
| 1 | Keyword research: demand and competition estimates, overall score, formula shown | K A | 1 |
| 2 | Related terms, saved keywords | K | 1 |
| 3 | Video scorecard: views per hour, engagement, tags, checklist | K A | 1 |
| 4 | Channel tracking (competitors), side by side | K | 1 |
| 5 | Standouts: videos far above their channel's normal | K A | 2 |
| 6 | Trending: most viewed this week on a topic, plus YouTube's own charts | K | 2 |
| 7 | Alerts when a tracked channel has a standout | K A | 2 |
| 8 | My channel dashboard | K, S for private stats | 2 |
| 9 | Subscriber and traffic insights | S | 2 |
| 10 | Channel audit with next steps | K A | 2 |
| 11 | Best time to post | K A | 2 |
| 12 | Ideas, titles, descriptions, tags, scripts | C | 2 |
| 13 | Coach that knows your channel numbers | C | 2 |
| 14 | Thumbnail checker and simple thumbnail maker | -, C for the critique | 2 |
| 15 | Post to YouTube directly and to TikTok through Buffer: details, schedule | S, Buffer key for TikTok | 3 |
| 16 | Use it from the Claude app: research, audits, uploads | - | 3 |
| 17 | Browser extension with the scorecard on YouTube pages | K A | 4 |
| 18 | Export and delete your data | - | 1 |

**Left out this time:** cutting long videos into clips, AI-drawn thumbnails and voiceovers (each needs another paid service), human coaching and courses, Instagram tools, team accounts, editing videos that are already published, hosting it online.

## Milestones

1. **Working slice.** Done when you can search a keyword, open a scorecard and track a channel, using sample data.
2. **Everything else in the web app.** Done when every screen works on desktop and phone sizes with no console errors.
3. **Uploads and Claude.** Done when an upload passes against a stand-in for Google's upload server, survives an interruption, and Claude can call the tools.
4. **Extension.** Done when the panel shows on a watch page and a search page.
5. **Hand over.** README, keys guide, honest list of what is not verified.
