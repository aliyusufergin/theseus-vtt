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
| `npm run ext -- test examples/initiative` | the example extension |
| `npm run test:e2e` | GM and two players (one on an emulated phone) in a real browser: network traffic leaks, reloads, server restart, a faulty extension installed live and rolled back |

Benchmarks (after `npm run build`):

| Command | Measures |
|---|---|
| `node dist/test-e2e/bench-session.js` | a two-hour session on the server |
| `node dist/test-e2e/bench-fog.js` | map loading, fog reveal, image permission |
| `CPU_THROTTLE=4 node dist/test-e2e/bench-client.js` | frame times while dragging (rough phone approximation) |

Other scripts: `node dist/test-e2e/look.js <dir>` and `look-proposal.js <dir>` save screenshots of the table and of the proposal dialog; `shots.js` regenerates the README images.

## Rules of the codebase

- **Hidden information never leaves the server.** Anything a player must not see (GM-only records, hidden rolls, fogged pixels) is filtered on the server, in state, events and chat alike. A change that could weaken this needs a test that would catch the leak.
- **The core knows no game system**, and built-in extensions use only the public API (`Ctx`, `Rules`, `TableUi`). No special cases for built-ins in `src/`.
- **Persistent data changes come with a migration.**
- **Performance is measured, not assumed.** If a change touches a hot path (commands, visibility, drawing, images), run the relevant benchmark and put the numbers in the pull request.
- User-facing text is in Turkish for now.

## Pull requests

- Keep them focused; one change per pull request.
- Describe what changed and how you checked it.
- Commit messages: a short summary line in the imperative, then details if needed.

## Code of conduct

This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md).
