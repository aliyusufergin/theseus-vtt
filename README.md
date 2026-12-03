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
- **Play over the internet** at a lasting address through Tailscale Funnel (`npm start -- --tailscale`), or at a new address each time through a Cloudflare quick tunnel (`npm start -- --tunnel`). Or on your local network.
- **Desktop app** for Windows, macOS and Linux: the GM opens the table with one click, with no terminal; players on a computer can join from it by pasting a link.
- **Installable on phones** as an app (a PWA), from the player link.
- **Built-in extensions:**
  - a tiled map for large images, in scenes the GM prepares out of the players' sight and then shows them;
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

To play over the internet, choose one:

- **A lasting address (Tailscale Funnel):** install [Tailscale](https://tailscale.com/download), log in with a free account, and run `npm start -- --tailscale`. The address is your computer's name on your tailnet (`https://<computer>.<tailnet>.ts.net`) and stays the same every session, so the same player link and installed phone apps keep working. The first time, Tailscale asks you to allow Funnel on your tailnet; the link is printed. The funnel is open only while the table is: it closes with it. If the table is killed outright (a crash, a force quit), the funnel is closed the next time the table opens. If you already use `tailscale serve` or `funnel` on this computer, the table leaves those settings alone and does not open.
- **A new address each time (Cloudflare quick tunnel):** install [cloudflared](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/) and run `npm start -- --tunnel`. No account needed. Players who come back through a new link and type the same name get their old identity and tokens back.

A table started with plain `npm start` can also switch between these from the GM's **Oyuncu davet et** window. Either way only the table is reachable from the internet, not the rest of your computer; joining needs the player link.

The table is saved in `data/`; stop and start the server and it continues where it left off.

### Desktop app

The desktop app runs the same table without a terminal.

- **Masayı aç** (open a table) starts it on this computer and shows it to you as the GM. The player links are behind the **Oyuncu davet et** (invite players) button at the top right, with copy buttons.
- The same invite window chooses how players reach the table: on the local network, over the internet at a new address each time (Cloudflare, needs cloudflared), or at a lasting address (Tailscale Funnel, needs Tailscale, logged in). The app's **Masa → İnternetten katılım** menu has the same choice. If something is missing, the window says what and offers a button that opens the page for it.
- **Masaya katıl** (join) opens a player link someone sent you.

The game is kept in your user folder (`Theseus/table` under the app data folder), and an agent's `npm run ext -- propose` finds it there.

Download the installer from the [latest release](https://github.com/aliyusufergin/theseus-vtt/releases/latest): `.exe` for Windows, `.dmg` for Apple Silicon Macs, and `.deb` for Debian or Ubuntu. Each one is built and tested on its own OS before it is attached.

The installers aren't signed yet:
- **Windows:** when Windows warns, choose *More info → Run anyway*. The first time you open a table, allow it on private networks; otherwise players on your network can't reach it.
- **macOS:** after the first try, allow the app in *System Settings → Privacy & Security* and click *Open Anyway*.

Internet play needs Tailscale or cloudflared on the GM's computer: Tailscale from its downloads page; cloudflared from Cloudflare's downloads page, or with `brew install cloudflared` on a Mac.

To run it from source, use `npm run desktop`.

### On a phone

Open the player link and add it to the home screen:
- **Android:** use *Install app* in Chrome's menu.
- **iPhone:** use *Share → Add to Home Screen* in Safari.

The app opens full screen and returns you to the table as yourself.
- Android installs it as an app only over https (an internet link). On a local network address it adds a shortcut that opens in the browser.
- With Tailscale Funnel the address stays the same, so an installed app works every session. A Cloudflare quick tunnel's address changes every time it starts: an app installed from an old address shows a page explaining that the table can't be reached. Open the new link and install again.

## Adding a feature with an agent

1. With the table running, start a coding agent in this folder and describe what you want. For example: *"Track initiative; skip monsters at 0 hp; players must not see monster hp."*
2. The agent reads [`AGENTS.md`](AGENTS.md) and writes the extension in `workshop/`.
3. It runs scenarios on a simulated table (`npm run ext -- test`). These are short sentences of the form "when this happens → this happens", each checked in seconds. It then opens the result in a headless browser as the GM and as a player.
4. The agent proposes the extension (`npm run ext -- propose`). Your screen shows each scenario, whether it held, and what it changed and who can see it. You click **Kur** (install) or **Reddet** (reject).

Two extensions fresh agents wrote from one request each, using only the docs:
- [`examples/initiative`](examples/initiative): initiative order that skips monsters at 0 hp, with monster hp kept from players. This one is a rule.
- [`examples/spell-areas`](examples/spell-areas): spell areas drawn on the map. Players see them; the GM's hidden ones never reach them. This one is drawing and UI.

## Speeding up the table with an agent

Ask a coding agent to speed up the table. It reads [`FUSION.md`](FUSION.md) and makes a **fused build**: a copy of the server, client and installed extensions that it may change in any way, including the core.

- Before you see it, every installed extension's scenarios and the end-to-end test (hidden information included) must hold on that build.
- Your screen shows what was measured against the standard build on the same machine, and whether the check held. You choose **Bu sürümle çalıştır** (run on this build) or **Reddet** (reject).
- While the table runs on a fused build, a bar on your screen says so, with a button back to the standard build. The desktop app's menu has the same button, and so does `npm start -- --standard`.
- If the build crashes, the table goes back by itself.

> On a fused build, keeping hidden information hidden is your responsibility, not the standard build's. The standard build itself never changes.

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
npm run test:desktop   # the desktop app, driven for real (Electron)
npm run fuse -- check <build>   # a fused build against every scenario and the end-to-end test
npm run bench -- --build <build> # a fused build measured next to this one
```

Benchmarks and other scripts are listed in [CONTRIBUTING.md](CONTRIBUTING.md). To write an extension by hand, read [`AGENTS.md`](AGENTS.md); it serves people as well as agents.

## Contributing

Issues and pull requests are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
