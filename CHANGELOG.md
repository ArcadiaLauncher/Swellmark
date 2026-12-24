# Changelog

## [Unreleased]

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
