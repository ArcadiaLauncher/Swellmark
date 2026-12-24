# Known issues

## Not tested yet

These need the owner's keys:

- Real YouTube data, Google sign-in, private statistics and a real upload. Tested only against stand-ins that follow Google's documentation.
- Real Claude answers inside the app. Request and reply handling are tested against a stand-in.
- The extension on the real youtube.com. Tested in Chrome on stand-in pages at the same addresses.

Not run for another reason:

- Adding Swellmark to Claude Code with the command in Settings. The program that command starts was tested by itself, from another folder, and answers with all 14 tools.
- The theme switch and the "delete everything" button in Settings, clicked in a browser.
- Real-data screens on a real-data server. They were checked by altering the sample server's replies in the browser.

## Limits

- Versions before 0.4.0 do not update themselves. Install 0.4.0 or newer once by hand.
- An update closes every running copy of Swellmark, including the one Claude uses. Claude may need a restart to see its tools again, and an upload Claude had started stops.
- The browser extension works only while Swellmark is open.
- YouTube has no Shorts flag, so 3 minutes or shorter counts as a Short.
- "Views per hour lately" appears after the app has seen a video twice, at least 50 minutes apart.
- A half-finished upload can continue for as long as Google keeps it open. After that it has to start again.
- An upload Claude started stops if Claude closes. Continue it on the Upload page with the same file.
- The Claude spending limit is checked before each request, so one answer can go slightly over.
