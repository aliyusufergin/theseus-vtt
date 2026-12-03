# Changelog

Notable changes. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Changed

- The table's screen is reorganized: the map fills the middle, and the side panels (chat, dice, tokens, fog) sit in tabs, with a dot on a tab when something new arrives there. On a phone the tabs are at the bottom and a panel opens over the map.
- Player links are behind an **Oyuncu davet et** (invite players) button. The same window chooses how players reach the table, including the lasting internet address, from the table's own screen (also for a table started with `npm start`).
- The top bar lists who is at the table and who is connected.
- With many extensions the tabs wrap onto more rows on a computer; on a phone they scroll sideways, with the map tab kept at the left.
- An empty map tells the GM what to do; the GM can drop a map image on it. Dice have one-tap buttons for single dice. Controls share one style, set by CSS variables that extension panels use too.

### Added

- Scenes. The GM prepares a new scene (map, tokens, fog) while players stay where they are and receive nothing of it, then shows it to them. Tokens and their fog stay in their scene and are as they were when the scene comes back; players' tokens are brought over from the tokens panel. A table from before scenes keeps its map as the first scene. Any extension's record with a `scene` field reaches players only while that scene is live.
- The grid can be aligned with a map image's own grid: the GM drags over a few of its squares, and the square size (fractions of a pixel too) and where squares start follow; the table's lines can be hidden. Fog cells, the ruler and pings follow the grid, and changing the grid keeps revealed areas revealed without ever opening a fogged one.
- A command reads back what it has written so far (`ctx.get`, `ctx.list`).
- Extensions can name their tab with a `title` in `manifest.json`.
- The table stores sounds (MP3, M4A, AAC, OGG, WAV, FLAC) as well as images, under the same rule: a player gets a file only when something shown to them names it. Exports carry them. The fake table makes one with `t.audio()`.
- Agent-written extensions in `workshop/`, each from one sentence of the GM's request and checked by its own scenarios: a ruler, pings, GM notes, token marks and health bars, handouts, rounds and an in-game clock with reminders, character sheets, a party inventory, and music with sound effects. They reach a table only as proposals the GM approves. The initiative and spell-area examples got Turkish tab names.

### Fixed

- Approving several proposals one after another no longer asks for each one twice: a proposal whose scenarios still hold on the changed table goes in; only one that no longer holds asks the GM to look again. Notices can be closed and the same one is not stacked; the list of agent-installed extensions is folded.
- A player connecting, or fetching an image, while a command's reactions were still running could be served the table between two of its steps (for example a new map before its fog was drawn). New connections and image fetches now wait until the table is between commands.
- `npm run fuse -- check --json` no longer cuts its output at 64 KB.

## [0.2.0] - 2026-12-02

### Changed

- `npm run bench` measures drag frames as the time each drag step's frame takes, with the browser's frame-rate cap off. Headless Chromium on macOS runs at 10 fps, so the old frame numbers measured the machine rather than the table there. Saved baselines from before keep a 60 fps floor (17 ms).

### Added

- A lasting internet address through Tailscale Funnel: `npm start -- --tailscale`, or **Masa → İnternetten katılım → Kalıcı adres** in the desktop app. The address is the computer's name on the GM's tailnet and stays the same every session, so player links and installed phone apps keep working. When Funnel still has to be allowed on the tailnet, or Tailscale is logged out or missing, the GM is told what to do and given the page. The funnel runs only as long as the table; one left by a table killed outright is closed when the table opens again. Tailscale serve/funnel settings of the GM's own are left alone. When the table moves to another port, the tunnel follows it.
- `test/tunnel-check.ts --tailscale` runs the real internet check through Tailscale Funnel and confirms the funnel is gone after the table closes.
- `npm run bench -- --android` measures dragging a token by touch on a real Android phone connected over adb (USB or wireless debugging), in whatever Chromium browser it has (Chrome, Brave, Samsung Internet…).

### Fixed

- The "table can't be reached" page of the installed phone app tries again by itself every few seconds and enters the table as soon as it is open (a table just started behind a tunnel takes a few seconds to be reachable).
- `npm run bench` dragged a token lying under the map's toolbar on the GM's screen, so its laptop frame number measured no drag at all; it now drags one in the middle of the map and fails if the drag did not move the token. The saved baseline is now the Mac's.
- With cloudflared missing, the desktop app's internet tunnel stayed "opening…" and could not be tried again.
- `npm run bench` stopped part way (`kill`, Ctrl-C) no longer leaves its table server running or its temporary folder behind.
- `AGENTS.md` pointed agents to the example extensions inside `extensions/`; they are in `examples/`.
- Stopping `npm run test:e2e` or `npm run fuse -- check` part way (a failure, Ctrl-C or `kill`) no longer leaves a test server running or its temporary folder behind.

## [0.1.0] - 2026-12-02

First public version.

### Added

- Core: an authoritative table that runs extension commands one at a time, per-record visibility plus extension visibility rules, an event log with snapshots, faults contained per extension.
- Built-in extensions: tiled map, tokens (owned and hidden), dice (with hidden rolls), chat (with whispers), fog of war computed on the server.
- Joining by link with a name; rejoining after reloads, dropped connections and restarts; Cloudflare quick tunnel for play over the internet.
- Agent surface: `AGENTS.md`, a fake table with scenarios (`npm run ext -- test`), a UI check in a headless browser with screenshots, proposals the GM approves in the browser (`npm run ext -- propose`).
- Restore points: every approved extension can be rolled back, returning the whole table to the moment before it was installed.
- Reports to the GM of extensions that fail or slow the table, with a one-click rollback.
- Export and import of a whole game as one file.
- Extension manifest: API version (`api: 1`), dependencies (`needs`); dependents' scenarios rerun when an extension is replaced.
- `npm run bench`: one performance check for the server, the network path and the browser, compared with saved numbers. The network part is measured from outside, against a server started as its own process, so the same numbers compare any build (`--build`).
- Desktop app (Electron) for Windows, macOS and Linux. It opens a table on this computer with no terminal, or joins one from a pasted link. Its menu turns the internet tunnel on and off. Installers (Windows `.exe`, macOS `.dmg`, Linux `.deb`) are built and tested on each OS and attached to each release.
- The table can be installed as an app on phones and computers (PWA). When the table can't be reached, the installed app shows a page explaining why.
- The GM's screen lists the player link for every address players can reach (the local network and the tunnel), each with a copy button.
- Fused builds: an agent can make a faster build of the whole table (core included) following `FUSION.md`. `npm run fuse -- init | check | propose` makes the working copy, then runs every installed extension's scenarios and the end-to-end test against the build over the network, then sends it to the GM. The GM sees the measured difference (`npm run bench -- --build`) and the check result, and chooses whether to run on it. One click goes back to the standard build. The desktop menu and `npm start -- --standard` do too, and so does a crash of the fused build.
- Two example extensions, each written by a fresh agent from one request: `examples/initiative` (initiative order, monster hp kept from players) and `examples/spell-areas` (circles on the map, the GM's hidden ones never reach players).

### Performance

- Map tiles and fog masks are encoded in parallel; an 8000 px map loads in about 1.25 s.
- The map keeps the layers below a changing one as a single picture; dragging on an emulated phone went from a 50 ms to a 17 ms 95th-percentile frame.
- A two-hour session (900 records) keeps token moves at 0.08 ms and a player's full view under 1.3 ms.
- Large maps get a quarter-resolution overview. Browsers load only the tiles in view and use the overview when zoomed out. A player's phone showing a whole 8000 px map decodes 16 tiles instead of 256 (about 16 MB of memory instead of 256 MB).

### Security

- Hidden information never leaves the server: GM-only records, hidden rolls and whispers are filtered per player, and fog masks on JPEG maps cover every compression block that holds a fogged pixel, so no trace of what is under the fog survives in the revealed pixels next to it.

[Unreleased]: https://github.com/aliyusufergin/theseus-vtt/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/aliyusufergin/theseus-vtt/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/aliyusufergin/theseus-vtt/releases/tag/v0.1.0
