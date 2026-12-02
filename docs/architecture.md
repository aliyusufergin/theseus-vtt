# Architecture

Theseus has a small core that knows nothing about any game. Everything a player sees comes from extensions: the map, tokens, dice, chat and fog.

```
browser (GM, players)                          server (Node)
┌──────────────────────┐   commands      ┌──────────────────────────────────────┐
│ client: panels, map  │ ──────────────▶ │ Table: one command at a time         │
│ extension UIs        │                 │   extension rules → ops              │
│                      │ ◀────────────── │   log + snapshots (data/)            │
└──────────────────────┘   only what     │   visibility filter per connection   │
                           this user     │ Images: tiles, fog masks (sharp)     │
                           may see       │ Proposals: scenarios, restore points │
                                         └──────────────────────────────────────┘
```

## The table (`src/core/table.ts`)

- **One authoritative state.** The state is `extension → collection → id → record`. Each record carries its data and `visibleTo`, which is `'all'` or a list of user ids; the GM sees everything.
- **Commands run one at a time,** in arrival order. A command may write only to its own extension's namespace, through `ctx.put` and `ctx.del`.
  - If it returns `{ error }`, everything it wrote is discarded and the user sees the message.
  - If it throws, the same happens, and the GM is told which extension failed.
- **Reactions.** After a command commits, extensions that listed it in `reactTo` may react to the change. The command and its reactions reach clients as one update. Clients never see an in-between state.
- **Visibility.**
  - `visible()` combines a record's `visibleTo` with the extensions' `see` rules. A `see` rule is asked only about records that have the fields in its `seeWhen`.
  - Each connection gets a projection, and after that only the differences.
  - An image can be downloaded only by a user who receives a record that names the image's hash in an `asset` field.
  - If an extension that has data or a `see` rule fails to load, players receive nothing: the table fails closed.
- **Log and snapshots** (`src/core/store.ts`).
  - Every commit is appended to `data/log.jsonl`, tagged with the extension and its version. Snapshots only make loading faster.
  - The log stores results, not commands. Replaying it never runs extension code, so dice results and code changes don't rewrite history.
- **Slow extensions.** A command or reaction that holds the queue for more than 100 ms is reported to the GM by name, as is a `see` rule that costs more than 30 ms over a player's view. Time spent waiting on image work doesn't count.

## Images (`src/core/images.ts`)

- Large maps are cut into 512 px tiles. Maps larger than 2048 px also get an overview at a quarter of the resolution.
- Browsers load only the tiles in view. When zoomed out they use the overview, so a phone never holds a whole large map in memory.
- Under fog, a partly revealed tile is replaced for players by a masked copy. The masking happens on the server, so fogged pixels never leave it.
- Masks reach as far as hidden pixels leave traces:
  - Each overview tile is shrunk from its own region only. On a downscaled tile, masks reach a few pixels further, because shrinking mixes neighbouring pixels.
  - On a JPEG tile, a mask covers every 16×16 compression block that holds a fogged pixel. So the edge of a revealed area can look up to 16 px darker than the cells say.
- Image work runs in libvips (sharp), in parallel, off the JavaScript thread.

## Extensions (`extensions/`, `src/server/extensions.ts`)

- An extension is a folder with a `manifest.json` and up to two parts:
  - `rules.ts`, which runs on the server;
  - `ui.ts`, which runs in the browser as a panel or as map layers.
- Both are bundled with esbuild. They run with full trust and are not sandboxed.
- An extension registered under an existing name replaces the original. Built-ins can be replaced the same way.
- The manifest declares the API version (`api: 1`) and dependencies (`needs`). When an extension is replaced, the scenarios of the extensions that depend on it run again.

## The agent surface (`src/agent/`, `AGENTS.md`)

- **Fake table:** the real `Table` in memory, with controlled dice, clock and ids, among about 400 background records.
- **Scenarios** are the extension author's checks. Each is named with one sentence of the form "when this happens → this happens", in the GM's language.
- **`npm run ext -- test`** runs the scenarios. For extensions with a UI, it also opens the resulting table in a headless browser, as the GM and as each player, and saves screenshots.
- **`npm run ext -- propose`** sends extensions to the running table:
  1. The server runs the scenarios again, in a worker, against what is actually installed.
  2. The GM sees the results and approves or rejects.
  3. Every approval leaves a restore point (`data/checkpoints.json`).
  4. Rolling back cuts the log to that point. What was cut is kept in `data/undone/`.

## Fused builds (`FUSION.md`, `src/agent/fusion.ts`, `src/server/fusion.ts`)

- **A fused build** is a folder with `dist/` and `extensions/`. It keeps the standard build's command line, protocol and data format.
- **Checking a build** (`fuse check`) is black-box:
  - `RemoteTable` starts the build's server with `--test` and runs every installed extension's scenarios through WebSocket and the `/test` endpoints.
  - The end-to-end test then runs against it (`THESEUS_BUILD`).
  - The test ends by going back to the standard build, which must open the same table and show everyone the same state.
- **Proposing** sends the build to `POST /fusion`. It is stored in `data/builds/<id>/`; the GM's choice is `data/build.json`.
- **Running.** `host.ts` (the standard build's code) starts the chosen build as a child process on the same port and data folder, with `--fused <id>`.
- **Going back to standard.** In every case `host.ts` reopens the standard build and clears the choice:
  - the child exits with code 75 (the GM's button);
  - the child crashes or does not come up (the reason is stored);
  - the desktop menu is used.

  So the way back never depends on the build's code.

## Server and client (`src/server/`, `src/client/`)

- **Server:** HTTP and WebSocket. Identity is a GM key and a join key; each player gets their own token, and a player who returns with the same name gets their old identity back. The server also handles export and import, and an optional internet tunnel (Tailscale Funnel at a lasting address, or a Cloudflare quick tunnel).
- **Opening a table** (`src/server/host.ts`): the server, the addresses players can reach and the optional tunnel (Tailscale Funnel or Cloudflare, each a child process that dies with the table). `npm start` and the desktop app both use it. The GM's screen lists the player link for each address.
- **Desktop app** (`src/desktop/`, Electron): the same server runs inside the app. Its data lives in the user's app-data folder (`src/server/places.ts`, which the agent CLI also reads). Table pages run without Node access. Only the app's own start page can ask it to open a table or a link.
- **Installable app (PWA):** a manifest, icons and a service worker. The worker never caches the table itself: code, state and images always come from the server. It only shows an explanation when the table can't be reached. A player's manifest starts at the player link, because a home-screen app may not share the browser's storage.
- **Client:** a single page. It mounts each extension's UI into a panel or into the main area. Through `window.theseus` it exposes the state the user may see, for debugging.
