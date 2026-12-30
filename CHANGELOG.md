# Changelog

## [Unreleased]

## [0.11.0] - 2026-12-30

### Added
- If TikTok refuses a post as spam, Recent posts now offers to post it by hand: a button that opens TikTok's upload page and one that copies your caption.
- A growth chart for TikTok in Overview: followers, views and likes over 7 days, 28 days, 90 days or a year.
- Swellmark notes your TikTok numbers each day it is open, even if you do not look at them.
- YouTube tags are sent with the video again.
- Your numbers refresh by themselves every 5 minutes while Swellmark is on screen, and a Refresh button at the top gets new ones right away. It says how old the numbers are.
- If YouTube or TikTok cannot be reached for a moment, the last numbers stay on screen.

### Changed
- YouTube videos go straight from Swellmark to your channel instead of through Buffer, so Buffer's limit of one Short a day no longer applies. YouTube allows 100 uploads a day and publishes scheduled videos itself. Sign in with Google once more to allow it.
- TikToks still go through Buffer, because TikTok keeps posts from personal apps private.
- "Posted" on YouTube now means YouTube finished getting the video ready.

## [0.10.0] - 2026-12-25

### Added
- Post videos to TikTok from Swellmark, through a free Buffer account. Add your Buffer key in Settings.
- Claude can post to TikTok too, after you say yes to each post.

### Changed
- YouTube videos are now posted through Buffer too. Add tags, thumbnails and the paid promotion label in YouTube Studio.
- Swellmark no longer asks about or sends an AI label. Add it yourself on YouTube or TikTok.
- Signing in with Google or TikTok now asks only to read your numbers.

### Removed
- Sending TikTok drafts to your phone, and the link to TikTok's own upload page.
- Uploading straight to YouTube, and changing who can see a video from Swellmark.
- Practice uploads with sample data. Posting is always real.

## [0.9.2] - 2026-12-25

### Fixed
- Signing in with TikTok failed with "The request parameters are malformed". TikTok did not accept how Swellmark labelled the request.

## [0.9.1] - 2026-12-25

### Fixed
- TikTok keys that TikTok would not test were not saved. Now only a key TikTok calls wrong is refused, and signing in is the real test.

## [0.9.0] - 2026-12-25

### Added
- TikTok in Overview, Audit and Best time: switch between YouTube and TikTok at the top of each page. It shows your followers, your public videos with views, likes, comments and shares, what beat your usual, and what to do next.
- The coach knows your TikToks and can suggest the next one.
- Claude tools `my_tiktok`, `audit_tiktok` and `best_time_to_post_tiktok`.
- Keywords can be searched on TikTok in one press, and a TikTok link pasted in the search box is ready to save.

### Changed
- To see your TikTok numbers, add the scopes `user.info.stats` and `video.list` on the TikTok developer site and sign in again in Settings. Drafts keep working without this.
- The privacy policy covers your TikTok numbers.

## [0.8.1] - 2026-12-24

### Fixed
- Updates failed to install while Claude was connected to Swellmark. The installer now closes that connection first. Restart Claude afterwards to connect again.

## [0.8.0] - 2026-12-24

### Added
- The coach and thumbnail reviews can use Qwen on your own computer, free and private. Reviews need the `qwen3-vl` model.
- Coach: chats are kept, answers can be stopped, copied, asked again or turned into a video plan, and other pages can send it a question.
- Overview: a goal for your next subscriber mark, changes against the two weeks before, and a "Do next" list.
- Workshop: fill in the whole draft at once, ask for a change to an answer, stop an answer.
- Keywords: compare saved keywords side by side, sort results, and see how many ranking videos are recent.
- Trending: choose a country, and Shorts or long videos.
- Upload and Best time: schedule for your best slot with one press.
- Thumbnail: ready colour sets, picture zoom and position, and your title as the words.
- TikTok: Qwen can write the caption.
- Ctrl+K jumps to the search box. Video files can be dropped onto the page.

### Changed
- New look: a channel header on Overview, large thumbnails on Standouts and Trending, score rings, and tidier menus.
- The coach and thumbnail reviews use Qwen unless you choose Claude in Settings.
- Your draft is kept after closing the app.
- Audit to-dos now say what to do.

### Fixed
- Settings no longer refuses a correct TikTok client key and secret.

## [0.7.0] - 2026-12-24

### Added
- The workshop can write with Qwen, a free model that runs on your own computer through Ollama. Swellmark starts Ollama when it is needed.

### Changed
- The workshop uses Qwen unless you choose Claude in Settings.

## [0.6.1] - 2026-12-24

### Fixed
- Google now asks which account to use, both when making the key and when signing in. Before, it could pick the wrong one and answer "restricted to personal use only".

## [0.6.0] - 2026-12-24

### Added
- Settings now connects YouTube in three guided steps, with buttons that open the right Google pages.
- The desktop app picks up a Google key file you download, or a YouTube or Claude key you copy, after you press its button.
- The Google key file can be added directly.

### Changed
- A Google sign-in is enough for real YouTube data. The separate YouTube API key is now optional.

## [0.5.0] - 2026-12-24

### Added
- TikTok page: open a TikTok search, and keep the videos worth studying with a note.
- Post to TikTok: write a caption, open TikTok's upload page, or send the video to your TikTok inbox as a draft.
- Voiceover page: turns a script into a WAV with Voicebox, a free app on your computer.
- Eight new tools for Claude: TikTok links, saved videos, drafts and voiceovers.

## [0.4.0] - 2026-12-24

First public release.

### Added
- Updates itself from GitHub: checks when it opens and every hour, downloads in the background, and installs when you restart or close it.
- Windows desktop app with its own installer. No terminal or browser needed.
- Key boxes in Settings. Each key is checked before it is saved, then the app restarts by itself.
- Settings for the monthly Claude limit and custom scores, and a button for the videos folder.
- Web app with keywords, scorecards, tracking, standouts, trending, alerts, overview, audit, best time, workshop, thumbnail maker and checker, coach and uploads.
- Claude connection with 14 tools.
- Browser extension for Chrome and Edge.
- Sample data mode.
