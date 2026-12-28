# Homebase

Windows desktop app: tasks, videos, Spanish words, and a main agent that runs three background helpers (Research, App ideas, Money). A round desktop menu that shrinks to an orb opens each screen, and calendar, email and social accounts can be linked view-only.

- `npm install`, then `npm start` to run it, `npm test` for the tests.
- `npm run dist` builds the installer into `dist/`. Needs `makensis`, and the videos to include in `videos/`.
- `npm run dist:small` builds `Homebase-Installer.exe` (about 2 MB, no videos), which downloads Electron from its GitHub release while installing and checks its SHA-256. Made because the 400 MB file would not download for Anthony.
- `lib/` has no Electron code, so it can be reused for a phone version. `main.js` is the Windows shell and `ui/` the screens.
- Data lives in `%APPDATA%\Homebase\data`. The API key, bank link and account passwords are encrypted with Windows' own protection.
- `ui/hud.*` is the ring and orb window, `ui/index.html` the panel. `lib/stats.js` reads the PC; graphics card and network use PowerShell, so they only work on Windows.
- Accounts: `lib/calendar.js` (private iCal link), `lib/mail.js` (IMAP with an app password, inbox opened read-only), `lib/social.js` (Windsor.ai key). To add another kind, write a reader and list it in `lib/accounts.js`.
- Voice runs on the computer itself with `sherpa-onnx-node` (kept on 1.13.8: from 2.0.0 on it can no longer turn plain text into speech for these voices), in a separate process (`voice-worker.js`): speech detection, speech to text, and the English and Spanish voices. `lib/voice.js` decides when it was spoken to (the wake word, or Ctrl+Shift+Space) and drops everything else. `lib/commands.js` holds the commands that work without Claude; anything else goes to the main agent. The ring's window owns the microphone and speakers (`ui/sound.js`).
- The voice parts are not in the installer. `lib/voice-pack.js` downloads them on first use (about 155 MB in all, 21 MB if only the Spanish voice is used), checks each SHA-256 and unpacks them into the data folder. To add a voice, add it there.
- `ui/core.js` draws the round instrument used on Home, in the rail, and in the ring. Every ring in it is a reading: the day and its events, open tasks, the three helpers, and the loudness of the voice.
- The Claude tab is claude.ai in its own `WebContentsView` (`openClaude` in `main.js`): separate sign-in, no preload, no access to Homebase data. `lib/claude-look.js` makes its large backgrounds clear so the rain shows through; Settings, Glass on the Claude tab turns that off.
- `node test/drive.mjs` clicks through the real app with a stand-in for Claude and sample accounts, and saves screenshots to `shots/`.
- Both windows are transparent, which rules out Windows' own resize, maximize and blur; `main.js` resizes and fills the screen itself. `--solid` (Settings, See-through glass) sets how much tint the glass has.
- `ui/rain.js` draws the Tokyo picture (`ui/scene.js`) behind the panel as wet glass with WebGL. It slows down when another app has the focus and stops when hidden. If WebGL isn't available the panel falls back to plain glass. Settings, Background switches to the desktop.
- `node test/voice-live.mjs` speaks commands into a pretend microphone and checks what the real app hears, does and says back.
- `node test/look.mjs Home Settings` takes quick pictures of the ring and the named tabs.
- Changing the app from inside it: `lib/design.js` keeps the tabs, colors, sizes, own pages and extra CSS, checks every change, and remembers 30 steps to undo. The Change app tab (`ui/change.js`), Settings, voice commands and the main agent all go through it. "Build something new" on that tab shows the Claude project where Homebase itself is worked on; its link is pasted in there, or put in `local.json` as `{"projectUrl": "https://claude.ai/..."}` before building (not published to Git).
- The hologram on Home is `ui/hologram.js` (WebGL). Its head, `ui/head-mesh.js`, is made by `tools/make-head.py` from MakeHuman's base mesh and targets, which are CC0 (makehumancommunity.org): an even blend of every face type, so it is nobody in particular. The mouth follows the loudness of the voice.
- Windows doesn't let an app pin itself to the taskbar. `pinnable()` in `main.js` gives both windows the right name, icon and start command, so pinning by hand gives one lasting icon, with a right-click menu.
- Eyes and ears: `lib/senses.js` decides what may be looked at or listened to (all off at first, three pictures per message, only while answering the person). `takeScreen` and `takePhoto` in `main.js` take the pictures, `Hub.describe` turns each into words so none is saved, and `ui/sight.js` opens the camera and the computer's own sound (Windows only).
- Thinking: `getClient()` in `main.js` returns either an API client (`lib/loop.js` runs the agent) or `lib/claude-code.js`, which runs the person's own unmodified Claude Code with `claude -p` and offers Homebase's tools to it over a local MCP server. It is for the person's own use with their own sign-in: a copy of Homebase given to other people should use API keys (see code.claude.com/docs/en/legal-and-compliance).
- `lib/hold.js` is hold-to-talk, `lib/skills.js` the saved skills, and `lib/offload.js` copies camera cards without changing them.

## Phone version

`phone/` is Homebase for an iPhone: a private Claude artifact (a page on claude.ai) with the same look, opened in the Claude app or Safari. `node tools/build-phone.mjs` puts it together in `dist/phone`, sharing the hologram, rain, colors and Spanish words with `ui/` and `lib/`; `node test/phone.mjs` clicks through it with stand-ins (needs Playwright).

- Tasks, conversation, words and settings are kept in the artifact's database, under the person's own private path (`phone/store.js`). They are separate from the desktop app's data.
- The main agent and helpers (`phone/agent.js`) run on the person's own Claude plan, with no API key, and only while the page is open. Calendar and email come from their Google Calendar and Gmail connectors, view-only. After the agent has looked at either, it can't start a web job in the same turn.
- The round display on Home (`phone/rings.js`) shows the hours of the day, today's tasks, and the time to the next event (full at six hours or more). The daily briefing (`Agent.brief`) runs the first time the app is open each day after 4 AM. Without permission to read the accounts it is put together on the phone from the task list alone; with it, Claude writes it from the tasks, calendar and newest email.
- The Food tab (`phone/food.js`) logs calories, protein, carbs and fat for each day. Claude estimates them from a picture or a few words, the estimate is added straight away, and the person can change every number or delete it. The picture is sent to Claude for the estimate and is not saved; only the numbers are.
- The artifact has to declare `db`, `user`, `sample` (with web search and images), `tts`, `ui`, and `mcp` for `Google Calendar: list_events` and `Gmail: search_threads, get_thread`.
- Videos go in `phone/videos` (not in Git), 720p and under 10 MB each: `name.mp4`, `name.jpg`, and a `videos.json` list of `file`, `title` and `size`.
