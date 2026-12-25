# Known issues

## Not tested yet

These need the owner's keys:

- Real YouTube data, Google sign-in, private statistics and a real upload. Tested only against stand-ins that follow Google's documentation.
- Real Claude answers inside the app. Request and reply handling are tested against a stand-in.
- TikTok sign-in and a real draft. TikTok's guide does not say clearly whether a Sandbox may send drafts, so this could be refused.
- Short TikTok share links (vm.tiktok.com) with a real one.
- The guided Google setup on Google's real pages. Its steps follow Google's help page, and Google may rename buttons.
- The extension on the real youtube.com. Tested in Chrome on stand-in pages at the same addresses.

Not run for another reason:

- The theme switch and the "delete everything" button in Settings, clicked in a browser.
- Real-data screens on a real-data server. They were checked by altering the sample server's replies in the browser.

## Limits

- Versions before 0.4.0 do not update themselves. Install 0.4.0 or newer once by hand.
- An update closes every running copy of Swellmark, including the one Claude uses. Claude may need a restart to see its tools again, and an upload Claude had started stops.
- TikTok allows 5 unposted drafts in 24 hours and closes an upload after an hour. A stopped TikTok upload starts again from the beginning.
- Voiceovers need Voicebox open. Its address (port 17493) is fixed.
- Thumbnail reviews use a second Qwen model, so the first review after writing something waits for that one to load too.
- Qwen can invent details, and its longer scripts come out short: an 8-minute request gave about 4 minutes of speech with qwen3:14b.
- The first Qwen answer waits for the model to load. That took about two minutes from a hard disk. Ollama frees the graphics memory (about 11 GB) 10 minutes after the last answer.
- Swellmark starts Ollama by itself only on Windows.
- The browser extension works only while Swellmark is open.
- YouTube has no Shorts flag, so 3 minutes or shorter counts as a Short.
- "Views per hour lately" appears after the app has seen a video twice, at least 50 minutes apart.
- A half-finished upload can continue for as long as Google keeps it open. After that it has to start again.
- An upload Claude started stops if Claude closes. Continue it on the Upload page with the same file.
- The Claude spending limit is checked before each request, so one answer can go slightly over.
