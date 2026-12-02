# Changelog

Notable changes. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- `npm run bench`: one performance check for the server, the network path and the browser, compared with saved numbers.

### Fixed

- Tests and benchmarks no longer leave temporary folders behind.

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

### Performance

- Map tiles and fog masks are encoded in parallel; an 8000 px map loads in about 1.1 s.
- The map keeps the layers below a changing one as a single picture; dragging on an emulated phone went from a 50 ms to a 17 ms 95th-percentile frame.
- A two-hour session (900 records) keeps token moves at 0.08 ms and a player's full view under 1.3 ms.

[Unreleased]: https://github.com/aliyusufergin/theseus-vtt/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/aliyusufergin/theseus-vtt/releases/tag/v0.1.0
