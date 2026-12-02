# Theseus

*The open-source virtual tabletop where you can replace every piece, and it's still your table.*

[![CI](https://github.com/aliyusufergin/theseus-vtt/actions/workflows/ci.yml/badge.svg)](https://github.com/aliyusufergin/theseus-vtt/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node 22+](https://img.shields.io/badge/node-%E2%89%A522-339933)

[Türkçe](README.tr.md)

Theseus is a self-hosted virtual tabletop (VTT) for tabletop role-playing games. It doesn't know any game system. Every feature is an extension, including the map, tokens, dice, chat and fog of war. Built-in extensions have no special access, and you can replace any of them.

You don't need to write code to add a feature. Describe it to a coding agent (Claude Code, Codex, pi, …). The agent writes the extension and tests it on a simulated table. You see what it does in your browser before anything changes, and one click puts the table back if you change your mind.

| GM, desktop | Player, phone |
|---|---|
| ![The GM's view: a dungeon map with fog, tokens including a hidden orc, chat with a whisper, and a hidden dice roll](docs/images/gm.png) | ![The same table on a player's phone: fogged rooms, the hidden orc and the hidden roll are absent](docs/images/phone.png) |

The player's phone never receives the fogged rooms, the hidden orc or the GM's hidden roll. Hidden information is filtered on the server; it is not merely hidden in the player's browser.

> **Status: early.** The core and the built-in extensions are complete and tested. The first real group session is next. For now the interface is in Turkish.

## Features

- **Join with a link.** Players get a link, type a name and play; they need no account. They rejoin as themselves after a reload, a dropped connection or a server restart. Phones work with touch.
- **Play over the internet** through a Cloudflare quick tunnel (`npm start -- --tunnel`), or on your local network.
- **Built-in extensions:**
  - a tiled map for large images;
  - tokens: owned by a player, or hidden by the GM;
  - dice, including hidden rolls;
  - chat with whispers;
  - fog of war computed on the server.
- **Secrets stay on the server.**
  - The server holds the only true state and sends each player only what they may see: state, events, chat and map pixels.
  - Under the fog, map tiles are cut on the server, so a player can't download the fogged area.
- **Add features by describing them** to an agent, using the workflow described below.
- **Undo an install.** Every approved extension leaves a restore point. One click returns the whole table to the moment before the install. Before it happens, the GM sees what will be lost.
- **Faults stay contained.** An extension that throws is caught and reported to the GM by name; the session keeps running. An extension that holds the table up for too long is reported too.
- **Export and import** a whole game as one file: state, images, extensions and their versions, and players.

## Quick start

You need [Node.js](https://nodejs.org) 22 or newer.

```sh
git clone https://github.com/aliyusufergin/theseus-vtt.git
cd theseus-vtt
npm install
npm start
```

The terminal prints a **GM link** and a **player link** for this computer and for each local network address.

- **GM link:** open it yourself and don't share it.
- **Player link:** send it to your players.

To play over the internet, install [cloudflared](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/) and run `npm start -- --tunnel`. The tunnel's address changes every time you start it. Players who come back through a new link and type the same name get their old identity and tokens back.

The table is saved in `data/`; stop and start the server and it continues where it left off.

## Adding a feature with an agent

1. With the table running, start a coding agent in this folder and describe what you want. For example: *"Track initiative; skip monsters at 0 hp; players must not see monster hp."*
2. The agent reads [`AGENTS.md`](AGENTS.md) and writes the extension in `workshop/`.
3. It runs scenarios on a simulated table (`npm run ext -- test`). These are short sentences of the form "when this happens → this happens", each checked in seconds. It then opens the result in a headless browser as the GM and as a player.
4. The agent proposes the extension (`npm run ext -- propose`). Your screen shows each scenario, whether it held, and what it changed and who can see it. You click **Kur** (install) or **Reddet** (reject).

[`examples/initiative`](examples/initiative) is an extension a fresh agent wrote from that one sentence, using only the docs.

## How it works

- **The server holds the only true state.** Browsers send commands. Extensions handle the commands on the server and write records.
- **Each record says who may see it.** Extensions can add visibility rules; fog is one. Every client receives only the records it may see.
- **Every write is logged** and tagged with the extension that made it. The log and periodic snapshots are what make restarts and restore points work.
- **Extensions are plain TypeScript modules with full trust.** Each one has:
  - optional server rules: commands, reactions to other extensions, visibility rules;
  - an optional browser UI: a panel, or layers drawn on the map.

  Built-ins use the same public API as everyone else.

More in [docs/architecture.md](docs/architecture.md).

> **Extensions run with full trust.** They are not sandboxed. Install only extensions you trust. Hidden information is guaranteed by the core and the built-in extensions; an extension you install can break that guarantee.

## Development

```sh
npm test               # core tests: hidden information, restarts, faulty extensions, undo
npm run test:e2e       # GM and two players in a real browser (needs Playwright's Chromium)
npm run typecheck
npm run ext -- test    # every extension's scenarios on the simulated table
npm run bench          # performance, compared with the saved numbers
```

Benchmarks and other scripts are listed in [CONTRIBUTING.md](CONTRIBUTING.md). To write an extension by hand, read [`AGENTS.md`](AGENTS.md); it serves people as well as agents.

## Contributing

Issues and pull requests are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
