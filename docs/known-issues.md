# Known issues

## Not tested yet

These need the owner's keys:

- Real Claude answers inside the app. Request and reply handling are tested against a stand-in.
- Moving or cancelling a waiting TikTok on the real Buffer. Tested against a stand-in that follows Buffer's guide. Posting works for real: TikToks went live by themselves right away (2026-12-30) and at a set time (2026-12-25), on a personal account.
- Short TikTok share links (vm.tiktok.com) with a real one.
- The guided Google setup on Google's real pages. Its steps follow Google's help page, and Google may rename buttons.
- The extension on the real youtube.com. Tested in Chrome on stand-in pages at the same addresses.

Not run for another reason:

- The theme switch and the "delete everything" button in Settings, clicked in a browser.
- Real-data screens on a real-data server. They were checked by altering the sample server's replies in the browser.

## Limits

- Versions before 0.4.0 do not update themselves. Install 0.4.0 or newer once by hand.
- An update closes every running copy of Swellmark, including the one Claude uses. Claude may need a restart to see its tools again, and an upload Claude had started stops.
- Buffer allows 1 GB per video, 30 uploads a minute and, on the free plan, 600 requests a day, about 1,000 in 30 days, and 10 TikToks waiting for their time.
- TikTok does not publish when it calls posts spam. It blocked four sent in the same second on 2026-12-30, yet took two in the same minute on 2026-12-26. One hour apart is Swellmark's own guess, and so is the warning about posting the same file again.
- Swellmark does not set YouTube thumbnails or paid promotion, and Buffer cannot set who can see a TikTok, its comments, duets or stitches.
- Voiceovers need Voicebox open. Its address (port 17493) is fixed.
- Thumbnail reviews use a second Qwen model, so the first review after writing something waits for that one to load too.
- Qwen can invent details, and its longer scripts come out short: an 8-minute request gave about 4 minutes of speech with qwen3:14b.
- The first Qwen answer waits for the model to load. That took about two minutes from a hard disk. Ollama frees the graphics memory (about 11 GB) 10 minutes after the last answer.
- Swellmark starts Ollama by itself only on Windows.
- The browser extension works only while Swellmark is open.
- YouTube has no Shorts flag, so 3 minutes or shorter counts as a Short.
- "Views per hour lately" appears after the app has seen a video twice, at least 50 minutes apart.
- An upload that stops, or whose page or Claude is closed, starts again from the beginning. Nothing is posted.
- The Claude spending limit is checked before each request, so one answer can go slightly over.
