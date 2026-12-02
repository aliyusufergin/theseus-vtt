# Making a fused build

When the GM asks you to speed up the table ("masayı hızlandır"), you make a **fused build**: a copy of this table's server, client and installed extensions that you may change in any way, including the core and the hidden-information filter, as long as it behaves the same from outside. The GM sees what you measured and what was checked, and decides. The standard build is never changed; the GM can go back to it with one click at any time, and the table goes back by itself if your build crashes.

On a fused build, keeping hidden information hidden is the GM's responsibility, not the standard build's. That is why the check below is strict: do not propose a build that does not pass it.

Everything you tell the GM is in their language (Turkish unless they write otherwise).

## The workflow

1. **Make a working copy:** `npm run fuse -- init <folder> [--data <table data>]` (outside this repository, e.g. `../theseus-fused`; `--data` is needed when the table's data is not `./data` or the desktop app's). It holds this build's source and every extension installed on the table: the built-ins, plus those the GM approved later, which come in as bundled JS. `node_modules` is a link to this installation's packages.
2. **Measure first** to find where the time goes: `npm run bench` here, and profile what is slow. Change what makes the table measurably faster for this GM's game, not what looks faster.
   - Know what can be gained. A move reaches five players on the same machine in about 1 ms, so the network the players are on is what they feel, and no build changes that. The heavy work is images: cutting a large map into tiles on the server, and drawing in the browser. If the GM asks for something no build can speed up, tell them so.
   - The check and the comparison need Playwright's Chromium (`npx playwright install --with-deps chromium`). `--with-deps` needs admin rights; without them, run `npx playwright install chromium` and tell the GM which system libraries are missing.
3. **Change the copy and build it:** `npm run build` in the copy.
4. **Check:** `npm run fuse -- check <folder>` (here, not in the copy). It starts your build's server with `--test` and runs every installed extension's scenarios against it over the network, then the end-to-end test, which covers hidden information over the network, restarts, proposals and rollback, export, and going back to the standard build. Everything must hold. A scenario is the GM's promise about their table, so never weaken one to make it pass.
   - The core's own unit tests (`npm test`) look inside the standard build, so they cannot run against yours. Hidden information is checked from outside instead: the extensions' scenarios cover hidden rolls, hidden tokens, fog and whispers as each player receives them, and the end-to-end test watches the network traffic of real browsers.
5. **Compare:** `npm run bench -- --build <folder>` measures the standard build and yours on the same machine, side by side, in alternating order. A difference within the noise floor shows as "fark yok". If nothing is faster, do not propose.
6. **Propose:** `npm run fuse -- propose <folder>`. This runs the check and the comparison again and sends the build to the running table (`npm start` or the desktop app). The GM sees what changed in the measurements and whether the check held, then clicks "Bu sürümle çalıştır" or "Reddet". While the table runs on a fused build it accepts no new one: the GM goes back to standard first.
   - The table accepts the build only if it comes from the same Theseus the table runs. It runs it only while the installed extensions are the ones it was checked with. When Theseus is updated, or the GM installs or rolls back an extension, the build stops being runnable and the table opens on the standard build: make a new one.
7. **Tell the GM** in plain words what you changed, what got faster, by how much, and that hidden information on this build is now their call.

## The contract

Your build is a folder holding `dist/server/main.js` and `extensions/`, run with Node from that folder; its packages are this installation's. From outside it must be indistinguishable from the standard build:

- **Command line.** It accepts the same flags: `--port`, `--data`, `--extensions`, `--test`, and `--fused <id>`.
- **`--fused <id>` is how the table runs it.** It serves the table on the given port and data folder, and shows the GM that the table runs on a fused build, with the button back. When the GM clicks that button it closes the table properly and exits with code **75**. On the IPC message `{ t: 'close' }` it closes properly and exits 0. On `{ t: 'bases', bases }` it updates the player links it shows the GM. It exits when the IPC channel disconnects. The standard build's `src/server/main.ts` does all of this; keep it.
- **Protocol.** The same WebSocket and HTTP protocol, `sync` included, and the same `/test` endpoints under `--test`. The test player ids are `p-1`, `p-2`, and so on.
- **Extensions.** It reports the same extensions with the same names and versions.
- **Data.** It reads and writes the same data folder in the same format, so the standard build can open whatever your build leaves behind (the end-to-end test checks this). The same steps write the same log entries in the same order: work done in parallel must still be recorded in the order the standard build records it.
- **Writes `server.json`.** It writes `server.json` with its port once it listens. That file is how the table knows your build is up.

A trap: esbuild moves every `import` of an outside package to the top of the bundle. Anything that must happen before a package loads (for example setting `UV_THREADPOOL_SIZE` for sharp) needs its own entry file with no static imports, which then imports the server.

Don't:

- edit `src/` or `extensions/` in this repository;
- add native packages (the build uses this installation's `node_modules`);
- send the build anywhere but the GM's own table.
