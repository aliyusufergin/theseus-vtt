# Contributing to Theseus

Thanks for your interest! Theseus is early, so issues that describe how you play (what worked, what got in the way) are as valuable as code.

## Before you start

- **Writing an extension?** You probably don't need to touch this repository. Read [`AGENTS.md`](AGENTS.md), put your extension in `workshop/<name>/`, and share it however you like (git, npm, a file).
- **Changing the core or a built-in extension?** Open an issue first for anything larger than a bug fix, so we can agree on the approach.

## Setup

```sh
npm install
npx playwright install --with-deps chromium   # for the browser tests and the agent's UI check
```

Node 22 or newer. The code is TypeScript, bundled by esbuild into `dist/` (`scripts/build.mjs`); every npm script builds first.

## Checks

Run these before opening a pull request; CI runs them too.

| Command | What it checks |
|---|---|
| `npm run typecheck` | types, including `extensions/`, `examples/` and `workshop/` |
| `npm test` | core: hidden information, restarts, faulty and slow extensions, undo, export |
| `npm run ext -- test` | every built-in extension's scenarios on the fake table, plus a look at their UI |
| `npm run ext -- test examples/initiative examples/spell-areas` | the example extensions |
| `npm run test:e2e` | GM and two players (one on an emulated phone) in a real browser: network traffic leaks, reloads, server restart, a faulty extension installed live and rolled back, installability as an app |
| `npm run test:desktop` | the desktop app: opening a table, joining from it, an agent's proposal finding its table (CI runs it against the packaged app on Windows, macOS and Linux) |

**Performance:** `npm run bench` measures the server (map loading, fog, commands and a player's view over a two-hour session, restart), the network path (a command reaching five players) and the browser (frame times while dragging, on a laptop and on an emulated phone). It compares the numbers with `bench/baseline.json` and exits with an error if something got more than 30% slower. Baselines are per machine: on a different machine the comparison is shown but not judged. After a deliberate change, save new numbers with `npm run bench -- --save` and commit them. The browser part needs Playwright's Chromium; `--no-browser` skips it. The frame numbers are how long the frame that draws each drag step takes, with the browser's frame-rate cap turned off (headless Chromium runs at 60 fps on Linux but at 10 fps on macOS, so the display's clock would measure the machine, not the table). 20 ms is 50 fps, 33 ms is 30 fps. The emulated phone is only a rough approximation of a real one; `npm run bench -- --android` measures a real Android phone connected over adb (USB or wireless debugging).

**Fused builds:** `npm run fuse -- check <build>` runs every installed extension's scenarios and the end-to-end test against another build of the server. `npm run bench -- --build <build>` measures it next to this one. [`FUSION.md`](FUSION.md) is the contract a fused build keeps.

Other scripts: `node dist/test-e2e/look.js <dir>` and `look-proposal.js <dir>` save screenshots of the table and of the proposal dialog; `shots.js` regenerates the README images.

## Rules of the codebase

- **Hidden information never leaves the server.** Anything a player must not see (GM-only records, hidden rolls, fogged pixels) is filtered on the server, in state, events and chat alike. A change that could weaken this needs a test that would catch the leak.
- **The core knows no game system**, and built-in extensions use only the public API (`Ctx`, `Rules`, `TableUi`). No special cases for built-ins in `src/`.
- **Persistent data changes come with a migration.**
- **Performance is measured, not assumed.** If a change touches a hot path (commands, visibility, drawing, images), run `npm run bench` and put the result in the pull request.
- User-facing text is in Turkish for now.

## Pull requests

- Keep them focused; one change per pull request.
- Describe what changed and how you checked it.
- Commit messages: a short summary line in the imperative, then details if needed.

## Code of conduct

This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md).
